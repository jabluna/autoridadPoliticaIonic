import { InterfaceSoundService } from './interface-sound.service';
import { Injectable, NgZone, inject, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Platform } from '@ionic/angular/standalone';
import OneSignal from 'onesignal-cordova-plugin';

export interface PushNotice { id:string; title:string; body:string; image?:string; autorNombre?:string; fecha?:number; leida?:boolean }
@Injectable({providedIn:'root'})
export class PushService {
 private sound=inject(InterfaceSoundService);
 private platform=inject(Platform);
 private zone=inject(NgZone);
 private ready?:Promise<void>;
 private uid:string|null=null;
 private queue=Promise.resolve();
 readonly notice=signal<PushNotice|null>(null);
 readonly inbox=signal<PushNotice[]>([]);
 get unreadCount(){return this.inbox().filter(x=>!x.leida).length;}
 private key(){return 'ap:push-inbox:'+this.uid;}
 private persist(){if(this.uid)try{localStorage.setItem(this.key(),JSON.stringify(this.inbox()));}catch{}}
 private restore(){try{this.inbox.set(JSON.parse(localStorage.getItem(this.key())||'[]'));}catch{this.inbox.set([]);}}
 private record(n:PushNotice){if(this.inbox().some(x=>x.id===n.id))return;this.inbox.update(x=>[{...n,fecha:Date.now(),leida:false},...x]);this.persist();}
 markRead(id:string){this.inbox.update(x=>x.map(m=>m.id===id?{...m,leida:true}:m));this.persist();}
 remove(ids:string[]){this.inbox.update(x=>x.filter(m=>!ids.includes(m.id)));this.persist();}
 private seen=new Set<string>();
 private initialize():Promise<void>{
  if(!this.ready)this.ready=this.platform.ready().then(()=>{
   OneSignal.initialize('e7398ad1-d700-4fb1-ba0e-80c2fdb68ea8');
   OneSignal.Notifications.addEventListener('foregroundWillDisplay',event=>{
    event.preventDefault();
    if(!this.uid)return;
    const n=event.getNotification();
    this.zone.run(()=>{if(this.seen.has(n.notificationId))return;this.seen.add(n.notificationId);if(this.seen.size>200)this.seen.delete(this.seen.values().next().value!);void this.sound.notification();this.receive({id:n.notificationId,title:n.title||'Autoridad Política',body:n.body||'',image:(n as unknown as {bigPicture?:string}).bigPicture,autorNombre:(n.additionalData as {autorNombre?:string}|undefined)?.autorNombre});});
   });
   OneSignal.Notifications.addEventListener('click',event=>{
    if(!this.uid)return;
    const n=event.notification;
    this.zone.run(()=>this.receive({id:n.notificationId,title:n.title||'Autoridad Política',body:n.body||'',image:(n as unknown as {bigPicture?:string}).bigPicture,autorNombre:(n.additionalData as {autorNombre?:string}|undefined)?.autorNombre}));
   });
  }).catch(e=>{this.ready=undefined;throw e;});
  return this.ready;
 }
 private receive(n:PushNotice){this.record(n);this.notice.set(n);}
 sync(uid:string|null):void{
  if(!Capacitor.isNativePlatform())return;
  this.queue=this.queue.then(async()=>{
   await this.initialize();
   if(!uid){this.uid=null;this.zone.run(()=>{this.notice.set(null);this.inbox.set([]);});this.seen.clear();OneSignal.User.pushSubscription.optOut();OneSignal.logout();OneSignal.Notifications.clearAll();return;}
   if(this.uid===uid)return;
   this.uid=uid;this.zone.run(()=>this.restore());OneSignal.login(uid);
   const granted=await OneSignal.Notifications.requestPermission(false);
   if(granted)OneSignal.User.pushSubscription.optIn();
  }).catch(e=>console.warn('OneSignal:',e));
 }
 dismiss(){this.notice.set(null);}
}
