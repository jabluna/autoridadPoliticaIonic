import { InterfaceSoundService } from './core/interface-sound.service';
import { Component, inject, HostListener } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { IonApp, IonRouterOutlet } from '@ionic/angular/standalone';
import { AuthService } from './core/auth.service';

@Component({
 selector:'app-root',standalone:true,imports:[IonApp,IonRouterOutlet,RouterLink,RouterLinkActive],
 template:`<ion-app [class.has-main-nav]="showNav"><ion-router-outlet></ion-router-outlet>
 @if(showNav){<nav class="main-nav" aria-label="Navegación principal">
 <a routerLink="/dashboard" [queryParams]="{tab:'resumen'}" [class.selected]="selected('resumen')" [attr.aria-current]="selected('resumen')?'page':null"><svg viewBox="0 0 24 24"><path d="M3 10l9-7 9 7v11h-6v-7H9v7H3z"/></svg>Home</a>
 <a routerLink="/mired" [class.selected]="selected('red')" [attr.aria-current]="selected('red')?'page':null"><svg viewBox="0 0 24 24"><rect x="9" y="2" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="16" y="16" width="6" height="6" rx="1"/><path d="M12 8v4M5 16v-4h14v4"/></svg>Mi red</a>
 <a routerLink="/dashboard" [queryParams]="{tab:'lideres'}" [class.selected]="selected('lideres')" [attr.aria-current]="selected('lideres')?'page':null"><svg viewBox="0 0 24 24"><circle cx="9" cy="7" r="4"/><path d="M2 21v-3a7 7 0 0 1 14 0v3M17 4a4 4 0 0 1 0 8M22 21v-3a6 6 0 0 0-4-6"/></svg>Líderes</a>
 @if(profile()?.rol==='cliente_admin'){<a routerLink="/dashboard" [queryParams]="{tab:'avisos'}" [class.selected]="selected('avisos')" [attr.aria-current]="selected('avisos')?'page':null"><svg viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>Notificaciones</a>}
 </nav>}</ion-app>`,
 styles:[`
 .has-main-nav ion-router-outlet{bottom:calc(64px + env(safe-area-inset-bottom,0px))}
 .main-nav{position:absolute;bottom:0;left:0;right:0;height:calc(64px + env(safe-area-inset-bottom,0px));box-sizing:border-box;padding:6px 8px calc(6px + env(safe-area-inset-bottom,0px));display:flex;gap:4px;z-index:100;background:var(--apg90);border-top:1px solid var(--apg91);box-shadow:0 -5px 20px #0003}
 .main-nav a{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;color:var(--apg86);text-decoration:none;font-size:10px;font-weight:600;border-radius:12px}
 .main-nav svg{width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
 .main-nav a.selected{background:var(--apg71);color:white}
 :host-context(.app-light) .main-nav{background:#fff;border-color:var(--apg97)}
 :host-context(.app-light) .main-nav a{color:var(--apg89)}
 :host-context(.app-light) .main-nav a.selected{color:#fff}
 `]
})
export class AppComponent{
 private sound=inject(InterfaceSoundService);
 @HostListener('document:click',['$event']) onInterfaceClick(event:MouseEvent){if(this.showNav)this.sound.handleClick(event);}

 private router=inject(Router);readonly profile=inject(AuthService).profile;
 get showNav(){return !!this.profile()&&!this.router.url.startsWith('/login')&&this.router.url!=='/';}
 selected(tab:string){const u=this.router.parseUrl(this.router.url);const path=u.root.children['primary']?.segments[0]?.path;return tab==='red'?path==='mired':path==='dashboard'&&(u.queryParams['tab']||'resumen')===tab;}
}
