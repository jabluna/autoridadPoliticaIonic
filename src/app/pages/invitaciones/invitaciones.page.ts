import { Component, inject, OnInit, OnDestroy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { IonContent, IonSpinner } from '@ionic/angular/standalone';
import { collection, getDocs } from 'firebase/firestore';
import { auth, db } from '../../core/firebase';
import { AuthService } from '../../core/auth.service';

type Filter='pendientes'|'aprobadas'|'historial'|'enviadas';
type Campaign={id:string;nombre:string;estado:string};
type Candidate={id:string;nombre:string;telefono?:string;correo?:string};
type Invitation={id:string;campanaNombre:string;categoria:string;estado:string;emisorNombre?:string;destinatarioNombre?:string;expiraEn?:string;aceptadaEn?:string;retiradaEn?:string;creadoEn?:string};
@Component({selector:'app-invitaciones',standalone:true,imports:[FormsModule,IonContent,IonSpinner],templateUrl:'./invitaciones.page.html',styleUrls:['./invitaciones.page.scss']})
export class InvitacionesPage implements OnInit,OnDestroy{
 private access=inject(AuthService);private router=inject(Router);
 private readonly url='https://autoridad-politica-web--autoridadpolitica.us-central1.hosted.app/api/invitaciones-red';
 private readonly uid=this.access.profile()?.uid;
 private destroyed=false;private searchVersion=0;
 campaigns:Campaign[]=[];campaignId='';term='';candidates:Candidate[]=[];selected:Candidate|null=null;
 incoming:Invitation[]=[];outgoing:Invitation[]=[];filter:Filter='pendientes';
 loading=false;searching=false;searched=false;sending=false;responding='';error='';searchError='';message='';
 get isOwner(){return this.access.profile()?.rol==='cliente_admin';}
 get counts(){return {pendientes:this.incoming.filter(x=>x.estado==='pendiente').length,aprobadas:this.incoming.filter(x=>x.estado==='aceptada').length,historial:this.incoming.filter(x=>!['pendiente','aceptada'].includes(x.estado)).length,enviadas:this.outgoing.length};}
 get visible(){const rows=this.filter==='enviadas'?this.outgoing:this.incoming.filter(x=>this.filter==='pendientes'?x.estado==='pendiente':this.filter==='aprobadas'?x.estado==='aceptada':!['pendiente','aceptada'].includes(x.estado));return [...rows].sort((a,b)=>(b.creadoEn||b.expiraEn||'').localeCompare(a.creadoEn||a.expiraEn||''));}
 ngOnInit(){void this.load();}
 ngOnDestroy(){this.destroyed=true;this.searchVersion++;}
 private current(){return !this.destroyed&&!!this.uid&&this.access.profile()?.uid===this.uid&&auth.currentUser?.uid===this.uid;}
 private async request(method='GET',query='',body?:Record<string,unknown>){
  const user=auth.currentUser;if(!user||!this.current())throw Error('Sesión requerida.');
  const token=await user.getIdToken();if(!this.current())throw Error('La sesión cambió.');
  const response=await fetch(this.url+query,{method,headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const raw=await response.text();let data:any;try{data=JSON.parse(raw);}catch{throw Error('Servidor de invitaciones: HTTP '+response.status);}
  if(!response.ok)throw Error(data.error||'No fue posible completar la solicitud.');
  if(!this.current())throw Error('La sesión cambió.');
  return data;
 }
 async load(){if(this.loading)return;this.loading=true;this.error='';
  try{
   const p=this.access.profile();if(!p||!this.current())throw Error('Sesión requerida.');
   const [received,sent,campaigns]=await Promise.all([this.request(),this.isOwner?this.request('GET','?tipo=enviadas'):Promise.resolve({invitaciones:[]}),this.isOwner?getDocs(collection(db,'clientes',p.clienteId,'campanas')):Promise.resolve(null)]);
   if(!this.current())return;
   this.incoming=received.invitaciones||[];this.outgoing=sent.invitaciones||[];
   if(campaigns){this.campaigns=campaigns.docs.map(d=>({id:d.id,nombre:String(d.data()['nombreCampana']||'Campaña'),estado:String(d.data()['estado']||'')}));const saved=localStorage.getItem('ap:campana:'+p.clienteId);this.campaignId=(this.campaigns.find(c=>c.id===this.campaignId)||this.campaigns.find(c=>c.id===saved)||this.campaigns.find(c=>c.estado==='activa')||this.campaigns[0])?.id||'';}
  }catch(e){if(this.current())this.error=this.describe(e);}
  finally{this.loading=false;}
 }
 changeTerm(value:string){this.term=value;this.searchVersion++;this.selected=null;this.candidates=[];this.searched=false;this.searching=false;this.searchError='';}
 async search(){if(!this.isOwner||this.term.trim().length<3||this.sending)return;const version=++this.searchVersion;this.searching=true;this.searched=true;this.selected=null;this.candidates=[];this.searchError='';
  try{const data=await this.request('GET','?buscar='+encodeURIComponent(this.term.trim()));if(this.current()&&version===this.searchVersion)this.candidates=data.resultados||[];}
  catch(e){if(this.current()&&version===this.searchVersion)this.searchError=this.describe(e);}
  finally{if(version===this.searchVersion)this.searching=false;}
 }
 async invite(){const selected=this.selected,campanaId=this.campaignId;if(!this.isOwner||!selected||!campanaId||this.sending)return;this.sending=true;this.searchError='';this.message='';
  try{await this.request('POST','',{campanaId,destinatarioClienteId:selected.id});if(!this.current())return;this.changeTerm('');this.message='Invitación registrada correctamente. El destinatario puede responder desde su cuenta.';this.filter='enviadas';await this.load();}
  catch(e){if(this.current())this.searchError=this.describe(e);}
  finally{this.sending=false;}
 }
 async respond(item:Invitation,decision:'aceptar'|'rechazar'|'retirar'){
  if(!this.isOwner||this.responding||this.filter==='enviadas'||(decision==='retirar'?item.estado!=='aceptada':item.estado!=='pendiente'))return;
  if(decision==='retirar'&&!confirm('¿Retirarte de esta vinculación? Se conserva tu red propia.'))return;
  this.responding=item.id;this.error='';this.message='';
  try{await this.request('PATCH','',{id:item.id,decision});if(!this.current())return;this.message=decision==='aceptar'?'Invitación aprobada.':decision==='rechazar'?'Invitación rechazada.':'Vinculación retirada.';this.filter=decision==='aceptar'?'aprobadas':'historial';await this.load();}
  catch(e){if(this.current())this.error=this.describe(e);}
  finally{this.responding='';}
 }
 label(state:string){return ({pendiente:'Pendiente',aceptada:'Aprobada',rechazada:'Rechazada',expirada:'Vencida',retirada:'Retirada'} as Record<string,string>)[state]||state;}
 date(value?:string){if(!value)return '';const d=new Date(value);return Number.isFinite(d.getTime())?d.toLocaleDateString('es-CO'):'';}
 private describe(e:unknown){return e instanceof Error?e.message:'No fue posible completar la solicitud.';}
 back(){void this.router.navigateByUrl('/dashboard');}
}
