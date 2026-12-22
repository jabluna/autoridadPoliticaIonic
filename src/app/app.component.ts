import { PushService } from './core/push.service';
import { CommercialService } from './core/commercial.service';
import { InterfaceSoundService } from './core/interface-sound.service';
import { Component, inject, effect, HostListener, ViewChild, OnInit, OnDestroy } from '@angular/core';
import { Router, RouterLink, NavigationEnd } from '@angular/router';
import { IonApp, IonRouterOutlet, Platform } from '@ionic/angular/standalone';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Subscription } from 'rxjs';
const NativeApp=registerPlugin<{exitApp():Promise<void>}>('App');
import { AuthService } from './core/auth.service';

@Component({
 selector:'app-root',standalone:true,imports:[IonApp,IonRouterOutlet,RouterLink],
 template:`<ion-app [class.has-main-nav]="showNav"><ion-router-outlet></ion-router-outlet>
 @if(showNav){<nav class="main-nav" aria-label="Navegación principal">
 <a routerLink="/dashboard" [queryParams]="{tab:'resumen'}" [class.selected]="selected('resumen')" [attr.aria-current]="selected('resumen')?'page':null"><svg viewBox="0 0 24 24"><path d="M3 10l9-7 9 7v11h-6v-7H9v7H3z"/></svg>Home</a>
 <a routerLink="/mired" [class.selected]="selected('red')" [attr.aria-current]="selected('red')?'page':null"><svg viewBox="0 0 24 24"><rect x="9" y="2" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="16" y="16" width="6" height="6" rx="1"/><path d="M12 8v4M5 16v-4h14v4"/></svg>Mi red</a>
 <a routerLink="/dashboard" [queryParams]="{tab:'lideres'}" [class.selected]="selected('lideres')" [attr.aria-current]="selected('lideres')?'page':null"><svg viewBox="0 0 24 24"><circle cx="9" cy="7" r="4"/><path d="M2 21v-3a7 7 0 0 1 14 0v3M17 4a4 4 0 0 1 0 8M22 21v-3a6 6 0 0 0-4-6"/></svg>Líderes</a>
 <a routerLink="/dashboard" [queryParams]="{tab:'avisos'}" [class.selected]="selected('avisos')" [class.master-unread]="commercial.unreadCount>0" [attr.aria-current]="selected('avisos')?'page':null"><svg viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>Mensajería @if(commercial.unreadCount){<small class="master-nav-badge" [attr.aria-label]="commercial.unreadCount+' avisos de Master sin leer'">Master {{commercial.unreadCount}}</small>}@else if(push.unreadCount){<small class="message-nav-badge">{{push.unreadCount}}</small>}</a>
 </nav><button type="button" class="floating-back" (click)="goBack()" aria-label="Atrás" title="Atrás"><svg viewBox="0 0 24 24"><path d="M19 12H5m7-7-7 7 7 7"/></svg></button>}
 @if(exitConfirm){<div class="exit-overlay" (click)="exitConfirm=false"><section role="alertdialog" aria-modal="true" aria-label="Confirmar salida" (click)="$event.stopPropagation()"><h2>¿Deseas salir de Autoridad Política?</h2><div><button (click)="exitConfirm=false">Cancelar</button><button (click)="exitApplication()">Salir</button></div></section></div>}</ion-app>
 @if(profile()){ @if(push.notice(); as notice){<aside class="push-banner" role="status"><button class="push-close" (click)="push.dismiss()" aria-label="Cerrar aviso">×</button><small><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg> NUEVO MENSAJE DE CAMPAÑA</small><strong>{{notice.title}}</strong><p>{{notice.body}}</p><a routerLink="/dashboard" [queryParams]="{tab:'avisos'}" (click)="push.dismiss()" class="push-view">Ver mensaje</a></aside>}}
`,
 styles:[`
 .push-banner{position:fixed;top:calc(16px + env(safe-area-inset-top,0px));left:12px;right:12px;z-index:2147483000;background:#c74608;color:#fff;border:2px solid #ffcf91;border-radius:16px;padding:16px 44px 16px 16px;box-shadow:0 10px 35px #0008;animation:push-enter .35s cubic-bezier(.2,.8,.2,1);pointer-events:auto}.push-banner small{display:flex;align-items:center;gap:8px;font-size:11px;font-weight:800;letter-spacing:.06em;color:#fff;margin-bottom:10px}.push-banner small svg{width:25px;height:25px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.push-banner strong{display:block;font-size:19px;line-height:1.25}.push-banner p{white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0 12px;font-size:15px;max-height:30vh;overflow:auto}.push-close{position:absolute;right:10px;top:10px;background:#ffffff25;color:white;font-size:26px;width:32px;height:32px;border-radius:50%}.push-view{display:inline-block;background:white;color:#9e3300;font-weight:800;padding:9px 16px;border-radius:9px;text-decoration:none}@keyframes push-enter{from{transform:translateY(-120%);opacity:0}to{transform:translateY(0);opacity:1}}
 .has-main-nav ion-router-outlet{bottom:calc(64px + env(safe-area-inset-bottom,0px))}
 .main-nav{position:absolute;bottom:0;left:0;right:0;height:calc(64px + env(safe-area-inset-bottom,0px));box-sizing:border-box;padding:6px 8px calc(6px + env(safe-area-inset-bottom,0px));display:flex;gap:4px;z-index:100;background:var(--apg90);border-top:1px solid var(--apg91);box-shadow:0 -5px 20px #0003}
 .main-nav a{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;color:var(--apg86);text-decoration:none;font-size:10px;font-weight:600;border-radius:12px}
 .main-nav svg{width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
 .floating-back{position:absolute;right:16px;bottom:calc(76px + env(safe-area-inset-bottom,0px));z-index:101;width:46px;height:46px;border-radius:50%;background:#014cff;color:#fff;border:1px solid #ffffff99;box-shadow:0 4px 15px #0005;display:grid;place-items:center}
 .floating-back svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
 .exit-overlay{position:absolute;inset:0;z-index:200;display:grid;place-items:center;background:#0008;padding:20px}.exit-overlay section{background:#17243a;color:white;border-radius:18px;padding:22px;width:min(100%,340px);box-sizing:border-box}.exit-overlay h2{font-size:19px;margin:0 0 20px}.exit-overlay section div{display:flex;gap:10px}.exit-overlay button{flex:1;padding:12px;border-radius:10px;background:#014cff;color:white}.exit-overlay button:first-child{background:#536178}:host-context(.app-light) .exit-overlay section{background:white;color:#17243a}
 .main-nav a.selected{background:var(--apg71);color:white}
 .main-nav a.master-unread{position:relative;border:1px solid #efad45;background:#f9b95020;color:#e6a43d;gap:2px}.main-nav a.master-unread.selected{background:#6f4211;color:#fff}.master-nav-badge,.message-nav-badge{position:absolute;top:1px;right:2px;background:#b93e15;color:#fff;padding:2px 5px;border-radius:9px;font-size:8px;font-weight:800;white-space:nowrap}.main-nav a{position:relative}.message-nav-badge{background:#014cff}:host-context(.app-light) .main-nav a.master-unread:not(.selected){color:#88500c}
 :host-context(.app-light) .main-nav{background:#fff;border-color:var(--apg97)}
 :host-context(.app-light) .main-nav a{color:var(--apg89)}
 :host-context(.app-light) .main-nav a.selected{color:#fff}
 `]
})
export class AppComponent implements OnInit,OnDestroy{
 readonly push=inject(PushService);
 readonly commercial=inject(CommercialService);
 private commercialSession=effect(()=>this.commercial.sync(this.profile()));
 private pushSession=effect(()=>this.push.sync(this.profile()?.uid||null));
 @ViewChild(IonRouterOutlet) outlet?:IonRouterOutlet;
 private platform=inject(Platform);private subscriptions=new Subscription();private routeHistory:string[]=[];private goingBack=false;exitConfirm=false;
 ngOnInit(){this.subscriptions.add(this.router.events.subscribe(event=>{if(event instanceof NavigationEnd){const url=event.urlAfterRedirects;if(url.startsWith('/login')||url==='/'){this.routeHistory=[];this.exitConfirm=false;return;}if(!this.goingBack&&this.routeHistory[this.routeHistory.length-1]!==url)this.routeHistory.push(url);}}));this.subscriptions.add(this.platform.backButton.subscribeWithPriority(100,()=>{if(this.showNav)this.goBack();}));}
 ngOnDestroy(){this.subscriptions.unsubscribe();}
 goBack(){if(this.exitConfirm){this.exitConfirm=false;return;}const page=this.outlet?.isActivated?this.outlet.component as {handleBack?:()=>boolean}:null;if(page?.handleBack?.())return;if(this.selected('resumen')){this.exitConfirm=true;return;}const current=this.router.url;while(this.routeHistory.length&&this.routeHistory[this.routeHistory.length-1]===current)this.routeHistory.pop();const target=this.routeHistory.pop()||'/dashboard?tab=resumen';this.goingBack=true;void this.router.navigateByUrl(target,{replaceUrl:true}).finally(()=>{this.goingBack=false;if(this.routeHistory[this.routeHistory.length-1]!==target)this.routeHistory.push(target);});}
 async exitApplication(){this.exitConfirm=false;if(Capacitor.getPlatform()==='android'){try{await NativeApp.exitApp();}catch{this.exitConfirm=true;}}}

 private sound=inject(InterfaceSoundService);
 @HostListener('document:click',['$event']) onInterfaceClick(event:MouseEvent){if(this.showNav)this.sound.handleClick(event);}

 private router=inject(Router);readonly profile=inject(AuthService).profile;
 get showNav(){return !!this.profile()&&!this.router.url.startsWith('/login')&&this.router.url!=='/';}
 selected(tab:string){const u=this.router.parseUrl(this.router.url);const path=u.root.children['primary']?.segments[0]?.path;return tab==='red'?path==='mired':path==='dashboard'&&(u.queryParams['tab']||'resumen')===tab;}
}
