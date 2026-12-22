import { InterfaceSoundService } from './interface-sound.service';
import { Injectable, NgZone, inject, signal, computed } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Platform } from '@ionic/angular/standalone';
import OneSignal from 'onesignal-cordova-plugin';
import { collection, onSnapshot, orderBy, query, limit, type Unsubscribe } from 'firebase/firestore';
import { auth, db } from './firebase';

export interface PushNotice {id:string;title:string;body:string;image?:string;autorNombre?:string;fecha?:number;leida?:boolean}
interface PushDiagnostic {native:boolean;externalId:string|null;subscriptionId:string|null;oneSignalId:string|null;optedIn:boolean;tokenReady:boolean;permission:boolean|null;linked:boolean;status:string}
const emptyDiagnostic=():PushDiagnostic=>({native:Capacitor.isNativePlatform(),externalId:null,subscriptionId:null,oneSignalId:null,optedIn:false,tokenReady:false,permission:null,linked:false,status:Capacitor.isNativePlatform()?'Pendiente de sincronización':'Navegador: bandeja Firebase, sin push nativo'});
@Injectable({providedIn:'root'})
export class PushService {
 private sound=inject(InterfaceSoundService);
 private platform=inject(Platform);
 private zone=inject(NgZone);
 private ready?:Promise<void>;
 private uid:string|null=null;
 private nativeUid:string|null=null;
 private nativeDetached=false;
 private loginRequestedFor:string|null=null;
 private loginRequestedAt=0;
 private needsSessionOptIn=true;
 private queue=Promise.resolve();
 private stopInbox?:Unsubscribe;
 private deviceQueue=Promise.resolve();
 private retiringUid:string|null=null;
 private lastDeviceSync='';
 private lastDeviceSyncAt=0;
 private deviceRetry?:ReturnType<typeof setTimeout>;
 private recoveryTimer?:ReturnType<typeof setTimeout>;
 private recoveryAttempts=0;
 private lastOptInAt=0;
 private remoteNeedsRecovery=false;
 readonly remotePushStatus=signal('Pendiente de consultar');
 readonly deviceRegistration=signal('Pendiente de registrar');
 readonly devicePath=signal('');
 private readonly deviceUrl='https://autoridad-politica-web--autoridadpolitica.us-central1.hosted.app/api/mensajeria/dispositivos';
 private hidden=new Set<string>();
 private read=new Set<string>();
 readonly notice=signal<PushNotice|null>(null);
 readonly inbox=signal<PushNotice[]>([]);
 readonly diagnostic=signal<PushDiagnostic>(emptyDiagnostic());
 readonly verifying=signal(false);
 private readonly remoteDevice=signal<{subscriptionId:string;verified:boolean;state:string}|null>(null);
 readonly notificationState=computed<'checking'|'active'|'inactive'|'pending'>(()=>{
  const d=this.diagnostic(),remote=this.remoteDevice();
  if(this.verifying())return 'checking';
  if(d.permission===false)return 'inactive';
  if(d.permission===null)return 'pending';
  if(!d.linked||!d.subscriptionId||!d.tokenReady||!d.optedIn)return 'pending';
  // Local readiness is independent of display text or Firestore network latency.
  if(remote?.subscriptionId===d.subscriptionId&&remote.verified&&remote.state==='desactivado')return 'inactive';
  return 'active';
 });
 readonly notificationDescription=computed(()=>{
  const d=this.diagnostic(),remote=this.remoteDevice(),state=this.notificationState();
  if(state==='checking')return 'Comprobando el permiso y la suscripción del dispositivo…';
  if(d.permission===false)return 'Activa las notificaciones en los ajustes del teléfono.';
  if(state==='inactive')return 'La suscripción requiere reactivación. Pulsa Verificar y sincronizar.';
  if(state==='active')return remote?.subscriptionId===d.subscriptionId&&remote.verified&&remote.state==='habilitado'?'Tu dispositivo está listo para recibir avisos.':'Token activo. Verificación del servidor pendiente.';
  if(d.permission===null)return 'Esperando la comprobación del dispositivo.';
  if(!d.tokenReady)return 'Aún no hay token disponible. Verifica y sincroniza.';
  return 'La vinculación de las notificaciones está pendiente.';
 });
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
   const current=this.diagnostic();
   if(current.externalId!==uid||current.subscriptionId!==d.subscriptionId||current.optedIn!==d.optedIn||current.tokenReady!==d.tokenReady)return;
   if(this.lastDeviceSync===fingerprint&&Date.now()-this.lastDeviceSyncAt<60000)return;
   this.zone.run(()=>this.deviceRegistration.set('Registrando dispositivo en Firestore…'));
   const token=await auth.currentUser.getIdToken();
   const data=await this.deviceRequest(token,{action:'sync',externalId:uid,subscriptionId:d.subscriptionId,oneSignalId:d.oneSignalId,plataforma:Capacitor.getPlatform(),suscrito:d.optedIn,tokenDisponible:d.tokenReady});
   if(this.uid!==uid||this.retiringUid===uid||auth.currentUser?.uid!==uid)return;
   const latest=this.diagnostic();
   if(latest.externalId!==uid||latest.subscriptionId!==d.subscriptionId||latest.optedIn!==d.optedIn||latest.tokenReady!==d.tokenReady)return;
   this.lastDeviceSync=fingerprint;this.lastDeviceSyncAt=Date.now();
   this.remoteNeedsRecovery=data.verificado===true&&data.estado==='desactivado';
   this.zone.run(()=>this.remoteDevice.set({subscriptionId:d.subscriptionId!,verified:data.verificado===true,state:String(data.estado||'pendiente')}));
   this.zone.run(()=>{this.devicePath.set(typeof data.ruta==='string'?data.ruta:'');this.deviceRegistration.set(data.verificado?'Guardado y verificado en Firestore':'Guardado en Firestore · verificación OneSignal pendiente ('+String(data.verificacion||'pendiente')+')');this.remotePushStatus.set(data.estado==='habilitado'?'Habilitado en OneSignal':String(data.estado||'Pendiente')+(typeof data.notificationTypes==='number'?' · código '+data.notificationTypes:''));});
   if(this.remoteNeedsRecovery)this.scheduleRecovery(uid);
   if(!data.verificado){clearTimeout(this.deviceRetry);this.deviceRetry=setTimeout(()=>{if(this.uid===uid&&this.retiringUid!==uid)void this.inspectNative(uid);},65000);}
  }).catch(e=>{if(this.uid===uid&&this.retiringUid!==uid){this.zone.run(()=>{this.devicePath.set('');this.deviceRegistration.set('Registro fallido: '+(e instanceof Error?e.message:'Error desconocido')+'. Pulsa Verificar y sincronizar.');});clearTimeout(this.deviceRetry);this.deviceRetry=setTimeout(()=>{if(this.uid===uid&&this.retiringUid!==uid)void this.inspectNative(uid);},65000);}});
 }
 async prepareLogout(uid:string):Promise<void>{
  if(!Capacitor.isNativePlatform()||this.uid!==uid)return;
  this.retiringUid=uid;clearTimeout(this.deviceRetry);clearTimeout(this.recoveryTimer);
  await this.queue.catch(()=>undefined);
  const id=this.diagnostic().subscriptionId;
  try{
   await this.deviceQueue;
   const user=auth.currentUser;if(!user||user.uid!==uid||!id)return;
   const token=await user.getIdToken();
   await this.deviceRequest(token,{action:'logout',subscriptionId:id},5000);
  }catch{ /* logout remains available offline */ }
  finally{try{await this.detachNative();}catch(e){console.warn('OneSignal logout:',e);}this.nativeUid=null;}
 }
 private async waitIdentity(expected:string|null):Promise<boolean>{
  for(let i=0;i<12;i++){
   const current=await OneSignal.User.getExternalId();
   if(expected===null?!current:current===expected)return true;
   await new Promise<void>(resolve=>setTimeout(resolve,250));
  }
  return false;
 }
 private async detachNative(){
  // Explicit logout and the Firebase profile effect share this single transition.
  if(this.nativeDetached)return;
  await this.initialize();
  this.nativeUid=null;this.loginRequestedFor=null;this.loginRequestedAt=0;
  this.needsSessionOptIn=true;
  const previous=await OneSignal.User.getExternalId();
  this.nativeDetached=true;
  if(previous)OneSignal.logout();
  // Logout detaches the named user and transfers the installation to an anonymous user.
  // Never opt out the physical installation on an account change: the next login
  // must inherit its existing FCM/APNs subscription. Campaign sends target named UIDs only.
  if(!await this.waitIdentity(null)){this.nativeDetached=false;console.warn('OneSignal: logout identity still pending');}
  OneSignal.Notifications.clearAll();
 }
 private scheduleRecovery(uid:string){
  if(this.recoveryTimer||this.recoveryAttempts>=5||this.uid!==uid||this.retiringUid===uid)return;
  const delays=[2000,5000,10000,20000,30000];
  this.recoveryTimer=setTimeout(()=>{
   this.recoveryTimer=undefined;
   if(this.uid!==uid||this.retiringUid===uid||auth.currentUser?.uid!==uid)return;
   this.recoveryAttempts++;
   // Recheck permission and current identity before attempting opt-in.
   this.syncNative(uid,false);
  },delays[this.recoveryAttempts]);
 }
 private async inspectNative(uid:string){
  if(!Capacitor.isNativePlatform()||this.uid!==uid||this.nativeUid!==uid||this.retiringUid===uid)return;
  try{
   const [externalId,subscriptionId,oneSignalId,optedIn,token,permission]=await Promise.all([OneSignal.User.getExternalId(),OneSignal.User.pushSubscription.getIdAsync(),OneSignal.User.getOnesignalId(),OneSignal.User.pushSubscription.getOptedInAsync(),OneSignal.User.pushSubscription.getTokenAsync(),OneSignal.Notifications.getPermissionAsync()]);
   if(this.uid!==uid||this.nativeUid!==uid||this.retiringUid===uid||auth.currentUser?.uid!==uid)return;
   const linked=externalId===uid,tokenReady=!!token;
   const d:PushDiagnostic={native:true,externalId,subscriptionId,oneSignalId,optedIn,tokenReady,permission,linked,status:!permission?'Permiso de notificaciones desactivado en el sistema':!linked?'Identificación pendiente':!tokenReady?'Esperando token de notificaciones':!optedIn?'Suscripción OneSignal desactivada':!subscriptionId?'Suscripción pendiente':'Suscripción vinculada y habilitada'};
   this.zone.run(()=>this.diagnostic.set(d));
   if(linked&&subscriptionId)this.registerDevice(uid,d);
   if(permission&&(!linked||!subscriptionId||!tokenReady||!optedIn||this.remoteNeedsRecovery))this.scheduleRecovery(uid);
  }catch{if(this.uid===uid)this.zone.run(()=>this.diagnostic.set({...emptyDiagnostic(),status:'No se pudo consultar OneSignal'}));}
 }
 private initialize():Promise<void>{
  if(!this.ready)this.ready=this.platform.ready().then(()=>{
   OneSignal.initialize('e7398ad1-d700-4fb1-ba0e-80c2fdb68ea8');
   const refresh=()=>{if(this.uid)void this.inspectNative(this.uid);};
   OneSignal.User.addEventListener('change',refresh);
   OneSignal.User.pushSubscription.addEventListener('change',refresh);
   OneSignal.Notifications.addEventListener('permissionChange',granted=>{if(this.uid&&this.retiringUid!==this.uid){if(granted){this.recoveryAttempts=0;this.syncNative(this.uid,false);}else void this.inspectNative(this.uid);}});
   this.platform.resume.subscribe(()=>{if(this.uid){this.recoveryAttempts=0;this.syncNative(this.uid,false);}});
   OneSignal.Notifications.addEventListener('foregroundWillDisplay',event=>{
    event.preventDefault();const uid=this.uid;if(!uid||this.nativeUid!==uid||this.retiringUid===uid)return;
    const n=event.getNotification(),extra=n.additionalData as {messageId?:string;autorNombre?:string}|undefined;
    void OneSignal.User.getExternalId().then(id=>{if(id===uid&&this.uid===uid&&this.retiringUid!==uid&&auth.currentUser?.uid===uid&&this.nativeUid===uid){n.display();this.zone.run(()=>this.receive({id:extra?.messageId||n.notificationId,title:n.title||'Autoridad Política',body:n.body||'',image:(n as unknown as {bigPicture?:string}).bigPicture,autorNombre:extra?.autorNombre}));}}).catch(()=>{});
   });
   OneSignal.Notifications.addEventListener('click',event=>{
    const uid=this.uid;if(!uid||this.nativeUid!==uid||this.retiringUid===uid)return;
    const n=event.notification,extra=n.additionalData as {messageId?:string;autorNombre?:string}|undefined;
    void OneSignal.User.getExternalId().then(id=>{if(id===uid&&this.uid===uid&&this.retiringUid!==uid&&auth.currentUser?.uid===uid)this.zone.run(()=>this.receive({id:extra?.messageId||n.notificationId,title:n.title||'Autoridad Política',body:n.body||'',image:(n as unknown as {bigPicture?:string}).bigPicture,autorNombre:extra?.autorNombre}));}).catch(()=>{});
   });
  }).catch(e=>{this.ready=undefined;throw e;});
  return this.ready;
 }
 private syncNative(uid:string|null,prompt:boolean,manual=false){
  if(!Capacitor.isNativePlatform())return;
  this.queue=this.queue.then(async()=>{
   await this.initialize();if(this.uid!==uid)return;
   if(!uid){await this.detachNative();return;}
   if(this.retiringUid===uid||auth.currentUser?.uid!==uid)return;
   // A named login transfers the installation's subscription. Explicit logout is
   // already handled by prepareLogout; do not trigger another anonymous transition here.
   if(this.uid!==uid||this.retiringUid===uid||auth.currentUser?.uid!==uid)return;
   this.nativeDetached=false;this.nativeUid=uid;
   if(await OneSignal.User.getExternalId()!==uid){
    // Do not restart a login which is still being processed by the SDK.
    if(this.loginRequestedFor!==uid||Date.now()-this.loginRequestedAt>=10000){
     this.loginRequestedFor=uid;this.loginRequestedAt=Date.now();
     OneSignal.login(uid);
    }
    if(!await this.waitIdentity(uid)){await this.inspectNative(uid);this.scheduleRecovery(uid);return;}
   }
   if(this.uid!==uid||this.retiringUid===uid||auth.currentUser?.uid!==uid)return;
   let granted=await OneSignal.Notifications.getPermissionAsync();
   if(!granted&&prompt)granted=await OneSignal.Notifications.requestPermission(manual);
   if(this.uid!==uid||this.retiringUid===uid||auth.currentUser?.uid!==uid)return;
   const linked=await OneSignal.User.getExternalId()===uid;
   const [optedIn,token]=await Promise.all([OneSignal.User.pushSubscription.getOptedInAsync(),OneSignal.User.pushSubscription.getTokenAsync()]);
   if(granted&&linked&&(!optedIn||this.remoteNeedsRecovery||(manual&&!token))&&Date.now()-this.lastOptInAt>=1500){
    this.lastOptInAt=Date.now();
    OneSignal.User.pushSubscription.optIn();
    this.needsSessionOptIn=false;
    this.lastDeviceSync='';
   }
   // The native SDK may report a new identity before its subscription is ready.
   // Read again after the transition, without restarting login or opting out.
   if(granted&&(!token||!optedIn||this.needsSessionOptIn)){
    this.needsSessionOptIn=false;
    for(let i=0;i<6;i++){
     if(this.uid!==uid||this.retiringUid===uid||auth.currentUser?.uid!==uid)return;
     if(await OneSignal.User.getExternalId()===uid&&await OneSignal.User.pushSubscription.getTokenAsync()&&await OneSignal.User.pushSubscription.getOptedInAsync())break;
     await new Promise<void>(resolve=>setTimeout(resolve,500));
    }
   }
   await this.inspectNative(uid);
  }).catch(e=>{console.warn('OneSignal:',e);if(this.uid===uid)this.zone.run(()=>this.diagnostic.set({...emptyDiagnostic(),status:'Error al vincular OneSignal'}));});
 }
 async refreshSubscription():Promise<void>{
  const uid=this.uid;if(!uid||!Capacitor.isNativePlatform()||this.verifying())return;
  this.verifying.set(true);this.lastDeviceSync='';this.lastOptInAt=0;this.recoveryAttempts=0;clearTimeout(this.recoveryTimer);this.recoveryTimer=undefined;
  try{this.syncNative(uid,true,true);await this.queue;await this.deviceQueue;}
  finally{if(this.uid===uid)this.zone.run(()=>this.verifying.set(false));}
 }
 sync(uid:string|null):void{
  if(this.uid===uid)return;
  clearTimeout(this.deviceRetry);clearTimeout(this.recoveryTimer);this.recoveryTimer=undefined;this.recoveryAttempts=0;this.lastOptInAt=0;this.needsSessionOptIn=true;this.loginRequestedFor=null;this.loginRequestedAt=0;this.remoteNeedsRecovery=false;this.remotePushStatus.set('Pendiente de consultar');this.remoteDevice.set(null);this.verifying.set(false);this.retiringUid=null;this.lastDeviceSync='';this.lastDeviceSyncAt=0;this.deviceRegistration.set('Pendiente de registrar');this.devicePath.set('');
  this.stopInbox?.();this.stopInbox=undefined;this.uid=uid;this.nativeUid=null;this.inbox.set([]);this.notice.set(null);this.inboxError.set('');this.diagnostic.set(emptyDiagnostic());this.hidden.clear();this.read.clear();
  if(uid){this.restore();this.listenInbox(uid);}
  this.syncNative(uid,true);
 }
 dismiss(){this.notice.set(null);}
}
