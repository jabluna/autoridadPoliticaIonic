import {CrearEtiquetaComponent} from '../../core/crear-etiqueta.component';
import { combinarEtiquetas } from '../../core/etiquetas';
import {Component,Input,OnChanges,OnDestroy,inject} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {Router} from '@angular/router';
import {IonIcon} from '@ionic/angular/standalone';
import {addIcons} from 'ionicons';
import {createOutline,trashOutline,personAddOutline,searchOutline} from 'ionicons/icons';
import {collection,doc,onSnapshot,query,where,setDoc,updateDoc,deleteDoc,serverTimestamp,type Unsubscribe} from 'firebase/firestore';
import {db,auth} from '../../core/firebase';
type Recruit={id:string;nombre:string;apellido:string;email:string;telefono:string;etiquetaId:string;creadoPor:string;consentimiento:boolean};
const empty=()=>({nombre:'',apellido:'',email:'',telefono:'',etiquetaId:'',consentimiento:false});
@Component({selector:'app-reclutados',standalone:true,imports:[FormsModule,IonIcon,CrearEtiquetaComponent],templateUrl:'./reclutados.component.html',styleUrls:['./reclutados.component.scss']})
export class ReclutadosComponent implements OnChanges,OnDestroy{
 @Input() clienteId='';@Input() campaignId='';@Input() uid='';@Input() owner=false;@Input() dark=false;
 private router=inject(Router);private stops:Unsubscribe[]=[];private scope='';private revision=0;
 rows:Recruit[]=[];labels:Record<string,{nombre:string;color:string}>={};form=empty();editing='';showForm=false;loading=true;busy=false;error='';search='';page=1;
 constructor(){addIcons({createOutline,trashOutline,personAddOutline,searchOutline});}
 get labelEntries(){return Object.entries(this.labels).map(([id,data])=>({id,...data})).sort((a,b)=>a.nombre.localeCompare(b.nombre,'es'));}
 get filtered(){const q=this.search.trim().toLocaleLowerCase('es');return this.rows.filter(r=>!q||[r.nombre,r.apellido,r.email,r.telefono,this.labels[r.etiquetaId]?.nombre||''].join(' ').toLocaleLowerCase('es').includes(q));}
 readonly pageSize=10;
 get pages(){return Math.max(1,Math.ceil(this.filtered.length/this.pageSize));}
 get visible(){return this.filtered.slice((Math.min(this.page,this.pages)-1)*this.pageSize,Math.min(this.page,this.pages)*this.pageSize);}
 private base(){return collection(db,'clientes',this.clienteId,'campanas',this.campaignId,'reclutados');}
 private stop(){this.stops.forEach(fn=>fn());this.stops=[];++this.revision;}
 ngOnChanges(){const scope=[this.clienteId,this.campaignId,this.uid,this.owner].join(':');if(scope===this.scope)return;this.stop();this.scope=scope;this.rows=[];this.labels={};this.error='';this.loading=true;this.page=1;this.showForm=false;this.busy=false;if(!this.clienteId||!this.campaignId||!this.uid||auth.currentUser?.uid!==this.uid){this.loading=false;return;}
 const rev=this.revision;const base=this.base();const list=this.owner?base:query(base,where('creadoPor','==',this.uid));
 this.stops.push(onSnapshot(list,s=>{if(rev!==this.revision)return;this.rows=s.docs.map(d=>({...d.data(),id:d.id} as Recruit)).sort((a,b)=>(a.nombre+' '+a.apellido).localeCompare(b.nombre+' '+b.apellido,'es'));this.page=Math.min(this.page,this.pages);this.loading=false;this.error='';},()=>{if(rev===this.revision){this.rows=[];this.loading=false;this.error='No fue posible consultar los registros. Revisa los permisos de Firebase.';}}));
 this.stops.push(onSnapshot(collection(db,'clientes',this.clienteId,'etiquetasNodo'),s=>{if(rev!==this.revision)return;this.labels=combinarEtiquetas(s.docs.map(d=>({id:d.id,nombre:String(d.data()['nombre']||''),color:String(d.data()['color']||'#014cff'),eliminada:d.data()['eliminada']===true})));},()=>{if(rev===this.revision)this.error='No fue posible consultar las etiquetas.';}));
 }
 ngOnDestroy(){this.stop();}
 labelCreated(e:{id:string;nombre:string;color:string}){this.labels={...this.labels,[e.id]:{nombre:e.nombre,color:e.color}};this.form.etiquetaId=e.id;}
 newEntry(){this.form=empty();this.editing='';this.showForm=true;this.error='';}
 edit(r:Recruit){this.editing=r.id;this.form={nombre:r.nombre,apellido:r.apellido,email:r.email,telefono:r.telefono,etiquetaId:r.etiquetaId,consentimiento:r.consentimiento===true};this.showForm=true;this.error='';}
 close(){if(!this.busy){this.showForm=false;this.editing='';this.form=empty();}}
 async save(){if(this.busy||auth.currentUser?.uid!==this.uid||!this.campaignId)return;const f=this.form,email=f.email.trim().toLowerCase(),telefono=f.telefono.trim();
 if(!f.nombre.trim()||!f.apellido.trim()||!/^\S+@\S+\.\S+$/.test(email)||telefono.replace(/\D/g,'').length<8||!this.labels[f.etiquetaId]||!f.consentimiento){this.error='Completa los datos, selecciona una etiqueta y confirma la autorización de tratamiento de datos.';return;}
 if(this.rows.some(r=>r.id!==this.editing&&r.email.toLowerCase()===email)){this.error='Ya existe un registro con este correo.';return;}
 const rev=this.revision,ref=this.editing?doc(this.base(),this.editing):doc(this.base());this.busy=true;this.error='';
 try{const payload={nombre:f.nombre.trim(),apellido:f.apellido.trim(),email,telefono,etiquetaId:f.etiquetaId,consentimiento:true,actualizadoEn:serverTimestamp()};if(this.editing)await updateDoc(ref,payload);else await setDoc(ref,{...payload,creadoPor:this.uid,creadoEn:serverTimestamp()});if(rev===this.revision){this.showForm=false;this.editing='';this.form=empty();}}
 catch(e){if(rev===this.revision)this.error=e instanceof Error?e.message:'No fue posible guardar.';}finally{if(rev===this.revision)this.busy=false;}
 }
 async remove(r:Recruit){if(this.busy||auth.currentUser?.uid!==this.uid||!confirm('¿Eliminar el registro de '+r.nombre+' '+r.apellido+'?'))return;const rev=this.revision;this.busy=true;this.error='';try{await deleteDoc(doc(this.base(),r.id));}catch{if(rev===this.revision)this.error='No se pudo eliminar el registro.';}finally{if(rev===this.revision)this.busy=false;}}
 convert(r:Recruit){if(this.busy||auth.currentUser?.uid!==this.uid||!r.consentimiento)return;void this.router.navigate(['/mired'],{queryParams:{reclutado:r.id,campana:this.campaignId}});}
}
