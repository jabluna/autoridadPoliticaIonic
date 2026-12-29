import {Component,OnInit} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {Router} from '@angular/router';
import {IonContent} from '@ionic/angular/standalone';
import {collection,doc,getDoc,getDocs} from 'firebase/firestore';
import {AuthService} from '../../core/auth.service';
import {db} from '../../core/firebase';
import {GalleryComponent} from '../dashboard/gallery.component';
@Component({selector:'app-galeria',standalone:true,imports:[FormsModule,IonContent,GalleryComponent],template:`
<ion-content [fullscreen]="true"><main>
<header><button type="button" (click)="back()" aria-label="Volver">←</button><div><small>AUTORIDAD POLÍTICA</small><h1>Galería</h1></div></header>
@if(loading){<p>Cargando campañas…</p>}
@else if(error){<p role="alert">{{error}}</p><button (click)="load()">Reintentar</button>}
@else if(campaigns.length){<label>Campaña<select [(ngModel)]="campaignId">@for(c of campaigns;track c.id){<option [value]="c.id">{{c.nombre}}</option>}</select></label><app-campaign-gallery [clienteId]="clienteId" [campaignId]="campaignId" [dark]="dark" [fullPage]="true"></app-campaign-gallery>}
@else{<p>No hay campañas disponibles.</p>}
</main></ion-content>`,styles:[`main{max-width:1100px;margin:auto;padding:calc(16px + env(safe-area-inset-top)) 14px 90px;color:var(--apg0)}header{display:flex;align-items:center;gap:14px;margin-bottom:16px}header button{padding:12px;border-radius:12px;background:#014cff;color:white;font-size:20px}h1{margin:3px 0;font-size:24px}small,label{font-size:12px;font-weight:600}select{display:block;width:100%;max-width:420px;margin:6px 0 14px;padding:12px;border:1px solid var(--apg91);border-radius:10px;background:var(--apg90);color:inherit}ion-content{--background:var(--apg1)}`]})
export class GaleriaPage implements OnInit{
 clienteId='';campaignId='';campaigns:{id:string;nombre:string}[]=[];loading=true;error='';
 constructor(private access:AuthService,private router:Router){}
 get dark(){return !document.body.classList.contains('app-light')&&!document.documentElement.classList.contains('app-light');}
 ngOnInit(){void this.load();}
 back(){void this.router.navigateByUrl('/dashboard');}
 async load(){this.loading=true;this.error='';try{const p=this.access.profile();if(!p)throw Error('Inicia sesión.');this.clienteId=p.clienteId;
 if(p.rol==='cliente_admin'){const s=await getDocs(collection(db,'clientes',p.clienteId,'campanas'));this.campaigns=s.docs.map(d=>({id:d.id,nombre:String(d.data()['nombreCampana']||'Campaña')}));}
 else if(p.campanaId){const d=await getDoc(doc(db,'clientes',p.clienteId,'campanas',p.campanaId));this.campaigns=d.exists()?[{id:d.id,nombre:String(d.data()['nombreCampana']||'Mi campaña')}]:[];}
 const saved=localStorage.getItem('ap:campana:'+p.clienteId);this.campaignId=this.campaigns.find(c=>c.id===saved)?.id||this.campaigns[0]?.id||'';
 }catch(e){this.error=e instanceof Error?e.message:'No se pudo cargar la galería.';}finally{this.loading=false;}}
}
