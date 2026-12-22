import { Injectable, signal, computed, inject, NgZone } from '@angular/core';
import { collection, doc, onSnapshot, orderBy, query, limit, type Unsubscribe } from 'firebase/firestore';
import { db } from './firebase';
import type { AppProfile } from './auth.service';
export interface CommercialRequest {id:string;tipo?:string;estado?:string;campanaSolicitada?:string;nivelesSolicitados?:number;planSolicitado?:string;planActual?:{id?:string;nombre?:string};valorAdicional?:number;respuestaAdmin?:string;observacionAdmin?:string;notaAdmin?:string;ultimoMensajeAdmin?:string;ultimoMensajeAdminEn?:unknown;ultimoMensajeAdminAdjunto?:{nombre?:string;url?:string};respondidoEn?:unknown;resueltoEn?:unknown;creadoEn?:unknown;comprobantePago?:{nombre?:string;url?:string};estadoPago?:string;}
export interface CommercialMessage {id:string;autor?:string;mensaje?:string;adjunto?:{nombre?:string;url?:string};creadoEn?:unknown;}
export interface MasterNotice {id:string;title:string;body:string;fecha:number;requestId?:string;attachment?:{nombre?:string;url?:string};leida?:boolean;}
export const millis=(v:unknown):number=>{const x=v as {toMillis?:()=>number;seconds?:number}|null|undefined;return typeof x?.toMillis==='function'?x.toMillis():typeof x?.seconds==='number'?x.seconds*1000:0;};
export const commercialLabel=(r:CommercialRequest):string=>r.tipo==='cambiar_plan'?'Cambio de Free a Premium':r.tipo==='agregar_campana'?'Agregar campaña: '+(r.campanaSolicitada||''):r.tipo==='aumentar_niveles'?'Ampliar multired a '+(r.nivelesSolicitados||'')+' niveles':'Solicitud comercial';
@Injectable({providedIn:'root'})
export class CommercialService {
 private zone=inject(NgZone);
 private identity='';
 private unsub:Unsubscribe[]=[];
 private threads=new Map<string,Unsubscribe>();
 private readKey='';
 readonly requests=signal<CommercialRequest[]>([]);
 readonly messages=signal<Record<string,CommercialMessage[]>>({});
 readonly platformNotices=signal<MasterNotice[]>([]);
 readonly readIds=signal<string[]>([]);
 readonly error=signal('');
 readonly loading=signal(false);
 readonly notifications=computed(()=>{
  const entries:MasterNotice[]=[...this.platformNotices()];
  const threads=this.messages();
  for(const r of this.requests()){
   const label=commercialLabel(r),resolved=millis(r.resueltoEn),answered=millis(r.respondidoEn);
   if(resolved){entries.push({id:'request:'+r.id+':resolved:'+resolved,title:label+' · '+(r.estado==='aprobada'?'Aprobada':r.estado==='rechazada'?'Rechazada':'Actualizada'),body:r.respuestaAdmin||r.observacionAdmin||r.notaAdmin||'Master actualizó el estado de tu solicitud.',fecha:resolved,requestId:r.id});}
   else if(answered){entries.push({id:'request:'+r.id+':response:'+answered,title:'Respuesta de Master · '+label,body:[r.respuestaAdmin||r.observacionAdmin||r.notaAdmin||'Master respondió tu solicitud.',Number(r.valorAdicional)>0?'Cotización: '+Number(r.valorAdicional).toLocaleString('es-CO',{style:'currency',currency:'COP',maximumFractionDigits:0}):''].filter(Boolean).join('\n'),fecha:answered,requestId:r.id});}
   const messages=(threads[r.id]||[]).filter(m=>m.autor==='master');
   for(const m of messages){entries.push({id:'request:'+r.id+':message:'+m.id,title:'Mensaje de Master · '+label,body:m.mensaje||m.adjunto?.nombre||'Archivo adjunto',fecha:millis(m.creadoEn),requestId:r.id,attachment:m.adjunto});}
   const latest=millis(r.ultimoMensajeAdminEn);
   if(latest&&!messages.some(m=>millis(m.creadoEn)>=latest-2000)){entries.push({id:'request:'+r.id+':latest:'+latest,title:'Mensaje de Master · '+label,body:r.ultimoMensajeAdmin||'Nuevo mensaje',fecha:latest,requestId:r.id,attachment:r.ultimoMensajeAdminAdjunto});}
  }
  const seen=new Set(this.readIds());return entries.sort((a,b)=>b.fecha-a.fecha).map(n=>({...n,leida:n.leida===true||seen.has(n.id)}));
 });
 get unreadCount(){return this.notifications().filter(n=>!n.leida).length;}
 markRead(id:string){if(this.readIds().includes(id))return;this.readIds.update(ids=>[...ids,id]);try{if(this.readKey)localStorage.setItem(this.readKey,JSON.stringify(this.readIds()));}catch{}}
 markThreadRead(requestId:string){for(const n of this.notifications())if(n.requestId===requestId)this.markRead(n.id);}
 sync(profile:AppProfile|null):void{
  const key=profile?.rol==='cliente_admin'?profile.uid+':'+profile.clienteId:'';
  if(key===this.identity)return;
  this.unsub.forEach(u=>u());this.unsub=[];this.threads.forEach(u=>u());this.threads.clear();this.identity=key;
  this.requests.set([]);this.messages.set({});this.platformNotices.set([]);this.readIds.set([]);this.error.set('');this.loading.set(false);this.readKey='';
  if(!key||!profile)return;
  this.readKey='ap:master-read:'+key;
  try{const saved=JSON.parse(localStorage.getItem(this.readKey)||'[]');if(Array.isArray(saved))this.readIds.set(saved.filter(x=>typeof x==='string'));}catch{}
  const base=['clientes',profile.clienteId] as const;
  this.loading.set(true);
  this.unsub.push(onSnapshot(query(collection(db,...base,'solicitudesPlan'),orderBy('creadoEn','desc')),snap=>this.zone.run(()=>{
   if(this.identity!==key)return;
   const rows=snap.docs.map(d=>({...d.data(),id:d.id} as CommercialRequest));this.requests.set(rows);this.loading.set(false);this.error.set('');
   const ids=new Set(rows.map(r=>r.id));
   for(const [id,stop] of this.threads)if(!ids.has(id)){stop();this.threads.delete(id);this.messages.update(m=>{const copy={...m};delete copy[id];return copy;});}
   for(const row of rows)if(!this.threads.has(row.id)){
    const stop=onSnapshot(query(collection(db,...base,'solicitudesPlan',row.id,'mensajes'),orderBy('creadoEn','desc'),limit(100)),ss=>this.zone.run(()=>{if(this.identity===key)this.messages.update(m=>({...m,[row.id]:ss.docs.map(d=>({...d.data(),id:d.id} as CommercialMessage)).reverse()}));}),()=>{});
    this.threads.set(row.id,stop);
   }
  }),()=>this.zone.run(()=>{if(this.identity===key){this.loading.set(false);this.error.set('No fue posible consultar las solicitudes comerciales. Revisa los permisos o la conexión.');}})));
  this.unsub.push(onSnapshot(collection(db,...base,'notificaciones'),snap=>this.zone.run(()=>{if(this.identity!==key)return;this.platformNotices.set(snap.docs.filter(d=>d.data()['origen']==='master').map(d=>{const v=d.data();return {id:'master:'+d.id,title:String(v['titulo']||'Notificación de Master'),body:String(v['mensaje']||v['descripcion']||''),fecha:millis(v['fecha']||v['createdAt']||v['creadoEn']),leida:v['leida']===true};}));}),()=>{}));
 }
}
