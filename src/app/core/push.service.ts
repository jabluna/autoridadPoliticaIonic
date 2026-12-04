import { Injectable, NgZone, inject, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Platform } from '@ionic/angular/standalone';
import OneSignal from 'onesignal-cordova-plugin';

export interface PushNotice { id:string; title:string; body:string }
@Injectable({providedIn:'root'})
export class PushService {
 private platform=inject(Platform);
 private zone=inject(NgZone);
 private ready?:Promise<void>;
 private uid:string|null=null;
 private queue=Promise.resolve();
 readonly notice=signal<PushNotice|null>(null);
 private seen=new Set<string>();
 private initialize():Promise<void>{
  if(!this.ready)this.ready=this.platform.ready().then(()=>{
   OneSignal.initialize('e7398ad1-d700-4fb1-ba0e-80c2fdb68ea8');
   OneSignal.Notifications.addEventListener('foregroundWillDisplay',event=>{
    event.preventDefault();
    if(!this.uid)return;
    const n=event.getNotification();
    this.zone.run(()=>{if(this.seen.has(n.notificationId))return;this.seen.add(n.notificationId);if(this.seen.size>200)this.seen.delete(this.seen.values().next().value!);this.notice.set({id:n.notificationId,title:n.title||'Autoridad Política',body:n.body||''});});
   });
   OneSignal.Notifications.addEventListener('click',event=>{
    if(!this.uid)return;
    const n=event.notification;
    this.zone.run(()=>this.notice.set({id:n.notificationId,title:n.title||'Autoridad Política',body:n.body||''}));
   });
  }).catch(e=>{this.ready=undefined;throw e;});
  return this.ready;
 }
 sync(uid:string|null):void{
  if(!Capacitor.isNativePlatform())return;
  this.queue=this.queue.then(async()=>{
   await this.initialize();
   if(!uid){this.uid=null;this.zone.run(()=>this.notice.set(null));this.seen.clear();OneSignal.User.pushSubscription.optOut();OneSignal.logout();OneSignal.Notifications.clearAll();return;}
   if(this.uid===uid)return;
   this.uid=uid;OneSignal.login(uid);
   const granted=await OneSignal.Notifications.requestPermission(false);
   if(granted)OneSignal.User.pushSubscription.optIn();
  }).catch(e=>console.warn('OneSignal:',e));
 }
 dismiss(){this.notice.set(null);}
}
