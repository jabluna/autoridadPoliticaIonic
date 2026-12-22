import { InterfaceSoundService } from './interface-sound.service';
import { Injectable, NgZone, inject, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Platform } from '@ionic/angular/standalone';
import OneSignal from 'onesignal-cordova-plugin';
import { collection, onSnapshot, orderBy, query, limit, type Unsubscribe } from 'firebase/firestore';
import { auth, db } from './firebase';

export interface PushNotice {id:string;title:string;body:string;image?:string;autorNombre?:string;fecha?:number;leida?:boolean}
interface PushDiagnostic {native:boolean;externalId:string|null;subscriptionId:string|null;oneSignalId:string|null;optedIn:boolean;tokenReady:boolean;linked:boolean;status:string}
const emptyDiagnostic=():PushDiagnostic=>({native:Capacitor.isNativePlatform(),externalId:null,subscriptionId:null,oneSignalId:null,optedIn:false,tokenReady:false,linked:false,status:Capacitor.isNativePlatform()?'Pendiente de sincronización':'Navegador: bandeja Firebase, sin push nativo'});
@Injectable({providedIn:'root'})
export class PushService {
 private sound=inject(InterfaceSoundService);
 private platform=inject(Platform);
 private zone=inject(NgZone);
 private ready?:Promise<void>;
 private uid:string|null=null;
 private nativeUid:string|null=null;
 private queue=Promise.resolve();
 private stopInbox?:Unsubscribe;
 private deviceQueue=Promise.resolve();
 private retiringUid:string|null=null;
 private lastDeviceSync='';
 private lastDeviceSyncAt=0;
 private deviceRetry?:ReturnType<typeof setTimeout>;
 readonly deviceRegistration=signal('Pendiente de registrar');
 readonly devicePath=signal('');
 private readonly deviceUrl='https://autoridad-politica-web--autoridadpolitica.us-central1.hosted.app/api/mensajeria/dispositivos';
 private hidden=new Set<string>();
 private read=new Set<string>();
 readonly notice=signal<PushNotice|null>(null);
 readonly inbox=signal<PushNotice[]>([]);
 readonly diagnostic=signal<PushDiagnostic>(emptyDiagnostic());
 readonly inboxError=signal('');
 get unreadCount(){return this.inbox().filter(x=>!x.leida).length;}
 private key(){return 'ap:push-inbox:'+this.uid;}
 private persist(){if(this.uid)try{localStorage.setItem(this.key(),JSON.stringify(this.inbox()));localStorage.setItem(this.key()+':hidden',JSON.stringify([...this.hidden]));localStorage.setItem(this.key()+':read',JSON.stringify([...this.read]));}catch{}}
 private restore(){this.hidden.clear();this.read.clear();try{const rows=JSON.parse(localStorage.getItem(this.key())||'[]');this.hidden=new Set<string>(JSON.parse(localStorage.getItem(this.key()+':hidden')||'[]'));this.read=new Set<string>(JSON.parse(localStorage.getItem(this.key()+':read')||'[]'));this.inbox.set(Array.isArray(rows)?rows.filter((n:PushNotice)=>!this.hidden.has(n.id)):[]);}catch{this.inbox.set([]);}}
 private record(n:PushNotice):boolean{
  if(!this.uid||this.hidden.has(n.id))return false;
  const old=this.inbox().find(x=>x.id===n.id),fresh=!old;
  const row={...old,...n,fecha:n.fecha||old?.fecha||Date.now(),leida:!!(old?.leida||n.leida||this.read.has(n.id))};
  this.inbox.update(x=>[row,...x.filter(m=>m.id!==n.id)].sort((a,b)=>(b.fecha||0)-(a.fecha||0)));this.persist();return fresh;
 }
 markRead(id:string){this.read.add(id);this.inbox.update(x=>x.map(m=>m.id===id?{...m,leida:true}:m));this.persist();}
 remove(ids:string[]){for(const id of ids)this.hidden.add(id);this.inbox.update(x=>x.filter(m=>!this.hidden.has(m.id)));this.persist();}
 private receive(n:PushNotice){if(this.record(n)){this.notice.set(n);void this.sound.notification();}}
 private listenInbox(uid:string){
  let initial=true;
  this.stopInbox=onSnapshot(query(collection(db,'usuarios',uid,'mensajesRecibidos'),orderBy('fecha','desc'),limit(250)),snap=>this.zone.run(()=>{
   if(this.uid!==uid||auth.currentUser?.uid!==uid)return;
   this.inboxError.set('');
   for(const change of snap.docChanges()){
    if(change.type==='removed')continue;
    const d=change.doc.data(),n:PushNotice={id:change.doc.id,title:String(d['title']||'Autoridad Política'),body:String(d['body']||''),image:String(d['image']||''),autorNombre:String(d['autorNombre']||''),fecha:d['fecha']?.toMillis?.()||0,leida:d['leida']===true};
    if(initial||change.type==='modified')this.record(n);else this.receive(n);
   }
   initial=false;
  }),()=>this.zone.run(()=>{if(this.uid===uid)this.inboxError.set('No se pudo sincronizar la bandeja con Firebase. Revisa la conexión y permisos.');}));
 }
 private async deviceRequest(token:string,body:Record<string,unknown>,timeoutMs=25000){
  // AbortController also works on older Android WebViews without AbortSignal.timeout.
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{
   const res=await fetch(this.deviceUrl,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),signal:controller.signal});
   const raw=await res.text();let data;
   try{data=JSON.parse(raw);}catch{throw Error('HTTP '+res.status+' · '+(res.status===404?'API de dispositivos no desplegada':'Respuesta del servidor no válida'));}
   if(!res.ok||!data.ok)throw Error('HTTP '+res.status+' · '+String(data.error||'Error del servidor')+(data.codigo?' ('+String(data.codigo)+')':''));
   return data;
  }catch(e){if(controller.signal.aborted)throw Error('Tiempo de espera agotado al registrar dispositivo');throw e;}
  finally{clearTimeout(timer);}
 }
 private registerDevice(uid:string,d:PushDiagnostic){
  if(!d.linked||!d.subscriptionId||this.retiringUid===uid)return;
  const fingerprint=JSON.stringify([uid,d.subscriptionId,d.oneSignalId,d.optedIn,d.tokenReady]);
  this.deviceQueue=this.deviceQueue.then(async()=>{
   if(this.uid!==uid||this.retiringUid===uid||auth.currentUser?.uid!==uid)return;
   if(this.lastDeviceSync===fingerprint&&Date.now()-this.lastDeviceSyncAt<60000)return;
   this.zone.run(()=>this.deviceRegistration.set('Registrando dispositivo en Firestore…'));
   const token=await auth.currentUser.getIdToken();
   const data=await this.deviceRequest(token,{action:'sync',externalId:uid,subscriptionId:d.subscriptionId,oneSignalId:d.oneSignalId,plataforma:Capacitor.getPlatform(),suscrito:d.optedIn,tokenDisponible:d.tokenReady});
   if(this.uid!==uid||this.retiringUid===uid)return;
   this.lastDeviceSync=fingerprint;this.lastDeviceSyncAt=Date.now();
   this.zone.run(()=>{this.devicePath.set(typeof data.ruta==='string'?data.ruta:'');this.deviceRegistration.set(data.verificado?'Guardado y verificado en Firestore':'Guardado en Firestore · verificación OneSignal pendiente ('+String(data.verificacion||'pendiente')+')');});
   if(!data.verificado){clearTimeout(this.deviceRetry);this.deviceRetry=setTimeout(()=>{if(this.uid===uid&&this.retiringUid!==uid)void this.inspectNative(uid);},65000);}
  }).catch(e=>{if(this.uid===uid&&this.retiringUid!==uid){this.zone.run(()=>{this.devicePath.set('');this.deviceRegistration.set('Registro fallido: '+(e instanceof Error?e.message:'Error desconocido')+'. Pulsa Verificar y sincronizar.');});clearTimeout(this.deviceRetry);this.deviceRetry=setTimeout(()=>{if(this.uid===uid&&this.retiringUid!==uid)void this.inspectNative(uid);},65000);}});
 }
 async prepareLogout(uid:string):Promise<void>{
  if(!Capacitor.isNativePlatform()||this.uid!==uid)return;
  this.retiringUid=uid;clearTimeout(this.deviceRetry);
  const id=this.diagnostic().subscriptionId;
  try{
   await this.deviceQueue;
   const user=auth.currentUser;if(!user||user.uid!==uid||!id)return;
   const token=await user.getIdToken();
   await this.deviceRequest(token,{action:'logout',subscriptionId:id},5000);
  }catch{ /* logout remains available offline */ }
  finally{try{OneSignal.User.pushSubscription.optOut();OneSignal.logout();OneSignal.Notifications.clearAll();}catch{}this.nativeUid=null;}
 }
 private async inspectNative(uid:string){
  if(!Capacitor.isNativePlatform()||this.uid!==uid||this.nativeUid!==uid||this.retiringUid===uid)return;
  try{
   const [externalId,subscriptionId,oneSignalId,optedIn,token]=await Promise.all([OneSignal.User.getExternalId(),OneSignal.User.pushSubscription.getIdAsync(),OneSignal.User.getOnesignalId(),OneSignal.User.pushSubscription.getOptedInAsync(),OneSignal.User.pushSubscription.getTokenAsync()]);
   if(this.uid!==uid||this.nativeUid!==uid)return;
   const linked=externalId===uid,tokenReady=!!token;
   const d:PushDiagnostic={native:true,externalId,subscriptionId,oneSignalId,optedIn,tokenReady,linked,status:!linked?'Identificación pendiente':!optedIn?'Notificaciones desactivadas':!subscriptionId||!tokenReady?'Suscripción pendiente':'Suscripción vinculada y habilitada'};
   this.zone.run(()=>this.diagnostic.set(d));
   if(linked&&subscriptionId)this.registerDevice(uid,d);
  }catch{if(this.uid===uid)this.zone.run(()=>this.diagnostic.set({...emptyDiagnostic(),status:'No se pudo consultar OneSignal'}));}
 }
 private initialize():Promise<void>{
  if(!this.ready)this.ready=this.platform.ready().then(()=>{
   OneSignal.initialize('e7398ad1-d700-4fb1-ba0e-80c2fdb68ea8');
   const refresh=()=>{if(this.uid)void this.inspectNative(this.uid);};
   OneSignal.User.addEventListener('change',refresh);
   OneSignal.User.pushSubscription.addEventListener('change',refresh);
   this.platform.resume.subscribe(()=>{if(this.uid)this.syncNative(this.uid,false);});
   OneSignal.Notifications.addEventListener('foregroundWillDisplay',event=>{
    event.preventDefault();const uid=this.uid;if(!uid||this.nativeUid!==uid)return;
    const n=event.getNotification(),extra=n.additionalData as {messageId?:string;autorNombre?:string}|undefined;
    void OneSignal.User.getExternalId().then(id=>{if(id===uid&&this.uid===uid&&auth.currentUser?.uid===uid)this.zone.run(()=>this.receive({id:extra?.messageId||n.notificationId,title:n.title||'Autoridad Política',body:n.body||'',image:(n as unknown as {bigPicture?:string}).bigPicture,autorNombre:extra?.autorNombre}));}).catch(()=>{});
   });
   OneSignal.Notifications.addEventListener('click',event=>{
    const uid=this.uid;if(!uid||this.nativeUid!==uid)return;
    const n=event.notification,extra=n.additionalData as {messageId?:string;autorNombre?:string}|undefined;
    void OneSignal.User.getExternalId().then(id=>{if(id===uid&&this.uid===uid&&auth.currentUser?.uid===uid)this.zone.run(()=>this.receive({id:extra?.messageId||n.notificationId,title:n.title||'Autoridad Política',body:n.body||'',image:(n as unknown as {bigPicture?:string}).bigPicture,autorNombre:extra?.autorNombre}));}).catch(()=>{});
   });
  }).catch(e=>{this.ready=undefined;throw e;});
  return this.ready;
 }
 private syncNative(uid:string|null,prompt:boolean){
  if(!Capacitor.isNativePlatform())return;
  this.queue=this.queue.then(async()=>{
   await this.initialize();if(this.uid!==uid)return;
   if(!uid){this.nativeUid=null;OneSignal.User.pushSubscription.optOut();OneSignal.logout();OneSignal.Notifications.clearAll();return;}
   this.nativeUid=uid;
   // Reassociate the current installation with Firebase UID every session/resume.
   OneSignal.login(uid);
   if(prompt){const granted=await OneSignal.Notifications.requestPermission(false);if(granted&&this.uid===uid)OneSignal.User.pushSubscription.optIn();}
   if(this.uid!==uid)return;
   await this.inspectNative(uid);
  }).catch(e=>{console.warn('OneSignal:',e);if(this.uid===uid)this.zone.run(()=>this.diagnostic.set({...emptyDiagnostic(),status:'Error al vincular OneSignal'}));});
 }
 refreshSubscription(){this.lastDeviceSync='';if(this.uid)this.syncNative(this.uid,true);}
 sync(uid:string|null):void{
  if(this.uid===uid)return;
  clearTimeout(this.deviceRetry);this.retiringUid=null;this.lastDeviceSync='';this.lastDeviceSyncAt=0;this.deviceRegistration.set('Pendiente de registrar');this.devicePath.set('');
  this.stopInbox?.();this.stopInbox=undefined;this.uid=uid;this.nativeUid=null;this.inbox.set([]);this.notice.set(null);this.inboxError.set('');this.diagnostic.set(emptyDiagnostic());this.hidden.clear();this.read.clear();
  if(uid){this.restore();this.listenInbox(uid);}
  this.syncNative(uid,true);
 }
 dismiss(){this.notice.set(null);}
}
