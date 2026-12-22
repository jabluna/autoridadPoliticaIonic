import { Component, inject, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { IonContent, IonIcon, IonSpinner } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { arrowBackOutline, personCircleOutline, diamondOutline, mailOutline, chevronForwardOutline } from 'ionicons/icons';
import { collection, doc, getDoc, getDocs, query, where, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { AuthService } from '../../core/auth.service';
import { PushService } from '../../core/push.service';
import { db, storage } from '../../core/firebase';
import { CommercialService, commercialLabel, millis, type CommercialRequest } from '../../core/commercial.service';
@Component({selector:'app-profile',standalone:true,imports:[FormsModule,IonContent,IonIcon,IonSpinner],templateUrl:'./perfil.page.html',styleUrls:['./perfil.page.scss']})
export class PerfilPage implements OnInit {
 private access=inject(AuthService);private router=inject(Router);private route=inject(ActivatedRoute);
 readonly push=inject(PushService);
 readonly commercial=inject(CommercialService);readonly profile=this.access.profile;
 readonly commercialOnly=this.route.snapshot.routeConfig?.path==='solicitudes-comerciales';
 readonly label=commercialLabel;
 loading=true;busy=false;error='';message='';editing=false;selectedId='';reply='';
 client:Record<string,any>={};
 form={nombre:'',apellido:'',responsable:'',telefono:'',departamento:'',ciudad:'',direccion:''};
 constructor(){addIcons({arrowBackOutline,personCircleOutline,diamondOutline,mailOutline,chevronForwardOutline});}
 ngOnInit(){void this.load();}
 ionViewWillEnter(){if(!this.loading)void this.load();}
 get isOwner(){return this.profile()?.rol==='cliente_admin';}
 get planName(){return String(this.client['plan']?.nombre||'Sin información');}
 get isFree(){const p=this.client['plan'];return !!p&&(p.meses!=null&&String(p.meses).trim()!==''?Number(p.meses)===0:[p.id,p.nombre].some((v:unknown)=>String(v||'').trim().toLowerCase()==='free'));}
 get isPaid(){return Number(this.client['plan']?.meses)>0;}
 get capacity(){return this.isPaid?'Ilimitada':this.isFree?String(this.client['plan']?.maxLideresPorPadre||5)+' × '+String(this.client['plan']?.nivelesMaximos||this.client['nivelesRed']||3):'Por confirmar';}
 get hasPending(){return this.commercial.requests().some(r=>r.tipo==='cambiar_plan'&&!['aprobada','rechazada'].includes(r.estado||''));}
 get selected(){return this.commercial.requests().find(r=>r.id===this.selectedId);}
 get selectedMessages(){return this.commercial.messages()[this.selectedId]||[];}
 get canReply(){return !!this.selected&&this.isOwner&&!['aprobada','rechazada'].includes(this.selected.estado||'');}
 status(s:string|undefined){return ({pendiente:'Pendiente',pago_pendiente:'Pago pendiente',aprobada:'Aprobada',rechazada:'Rechazada'} as Record<string,string>)[s||'']||s||'Pendiente';}
 date(v:unknown){const t=millis(v);return t?new Date(t).toLocaleString('es-CO'):'';}
 money(v:unknown){return Number(v||0).toLocaleString('es-CO',{style:'currency',currency:'COP',maximumFractionDigits:0});}
 safeUrl(v:unknown):string|null{try{const u=new URL(String(v||''));return u.protocol==='https:'?u.href:null;}catch{return null;}}
 async load(){
  const p=this.profile();if(!p){this.loading=false;this.error='Sesión requerida.';return;}
  this.loading=true;this.error='';this.commercial.sync(p);
  if(this.commercialOnly&&!this.isOwner){this.loading=false;this.error='Las solicitudes comerciales corresponden al propietario del plan.';return;}
  try{
   const c=await getDoc(doc(db,'clientes',p.clienteId));if(!c.exists())throw Error('No se encontró tu cuenta.');this.client=c.data();
   const u=await getDoc(doc(db,'usuarios',p.uid));const data=u.data()||{};
   if(this.isOwner){this.form={nombre:String(this.client['nombreCliente']||p.clienteNombre),apellido:'',responsable:String(this.client['responsable']||''),telefono:String(this.client['telefono']||''),departamento:String(this.client['ubicacion']?.departamento||''),ciudad:String(this.client['ubicacion']?.ciudad||''),direccion:String(this.client['ubicacion']?.direccion||'')};}
   else{
    if(!p.campanaId||!p.nodoId)throw Error('No tienes un nodo asignado.');
    const n=await getDoc(doc(db,'clientes',p.clienteId,'campanas',p.campanaId,'nodos',p.nodoId));const d=n.data();if(!d||d['uid']!==p.uid)throw Error('No se pudo verificar tu nodo.');
    this.form={nombre:String(d['nombre']||data['nombre']||''),apellido:String(d['apellido']||data['apellido']||''),responsable:'',telefono:String(d['telefono']||''),departamento:String(d['departamento']||''),ciudad:String(d['ciudad']||''),direccion:''};
   }
   const id=this.route.snapshot.queryParamMap.get('solicitud');if(id&&this.isOwner){this.selectedId=id;this.commercial.markThreadRead(id);}
  }catch(e){this.error=e instanceof Error?e.message:'No se pudo cargar tu perfil.';}
  finally{this.loading=false;}
 }
 async save(){
  const p=this.profile();if(!p||this.busy||!this.form.nombre.trim()||(!this.isOwner&&!this.form.apellido.trim())){this.error='Completa tu nombre.';return;}
  if(!this.form.telefono.trim()){this.error='Indica tu teléfono / WhatsApp.';return;}
  this.busy=true;this.error='';this.message='';
  try{
   const batch=writeBatch(db),user=doc(db,'usuarios',p.uid),f=this.form;
   if(this.isOwner){
    const c=doc(db,'clientes',p.clienteId),snap=await getDoc(c);
    if(!snap.exists()||(snap.data()['authUid']&&snap.data()['authUid']!==p.uid))throw Error('No tienes autorización para editar los datos del titular.');
    batch.update(c,{nombreCliente:f.nombre.trim(),responsable:f.responsable.trim(),telefono:f.telefono.trim(),'ubicacion.departamento':f.departamento.trim(),'ubicacion.ciudad':f.ciudad.trim(),'ubicacion.direccion':f.direccion.trim(),actualizadoEn:serverTimestamp()});
    batch.update(user,{nombre:f.nombre.trim(),apellido:'',actualizadoEn:serverTimestamp()});
   }else{
    if(!p.campanaId||!p.nodoId)throw Error('Nodo no asignado.');
    const n=doc(db,'clientes',p.clienteId,'campanas',p.campanaId,'nodos',p.nodoId),snap=await getDoc(n);if(!snap.exists()||snap.data()['uid']!==p.uid)throw Error('Nodo no autorizado.');
    batch.update(n,{nombre:f.nombre.trim(),apellido:f.apellido.trim(),telefono:f.telefono.trim(),departamento:f.departamento.trim(),ciudad:f.ciudad.trim(),actualizadoEn:serverTimestamp()});
    batch.update(user,{nombre:f.nombre.trim(),apellido:f.apellido.trim(),actualizadoEn:serverTimestamp()});
   }
   await batch.commit();this.editing=false;this.message='Datos actualizados correctamente.';await this.access.resolveSession();await this.load();
  }catch(e){this.error=e instanceof Error?e.message:'No fue posible guardar tus datos.';}finally{this.busy=false;}
 }
 async requestPremium(){
  const p=this.profile();if(!p||!this.isOwner||!this.isFree||this.hasPending||this.busy)return;
  if(!confirm('¿Enviar al Master una solicitud para pasar a Premium? Conservarás Free hasta que se apruebe el cambio.'))return;
  this.busy=true;this.error='';this.message='';
  try{
   const c=await getDoc(doc(db,'clientes',p.clienteId));const plan=c.data()?.['plan'];if(!c.exists()||!plan||Number(plan.meses)!==0||c.data()?.['planActivo']===false)throw Error('Tu membresía ya cambió. Actualiza el perfil.');
   const requests=collection(db,'clientes',p.clienteId,'solicitudesPlan');const existing=await getDocs(query(requests,where('tipo','==','cambiar_plan')));
   if(existing.docs.some(d=>!['aprobada','rechazada'].includes(d.data()['estado']||'')))throw Error('Ya tienes una solicitud de Premium en curso.');
   const target=doc(requests);await setDoc(target,{tipo:'cambiar_plan',planSolicitado:'premium',planActual:{id:String(plan.id||''),nombre:String(plan.nombre||'Free')},nivelesActuales:Number(c.data()?.['nivelesRed']||plan.nivelesMaximos||3),nivelesSolicitados:null,campanaSolicitada:null,clienteNombre:String(c.data()?.['nombreCliente']||p.clienteNombre),origen:'ionic',estado:'pendiente',creadoEn:serverTimestamp()});
   this.message='Solicitud enviada al Master. Recibirás su respuesta en Mensajería.';this.selectedId=target.id;void this.router.navigate(['/solicitudes-comerciales'],{queryParams:{solicitud:target.id}});
  }catch(e){this.error=e instanceof Error?e.message:'No fue posible enviar la solicitud.';}finally{this.busy=false;}
 }
 openRequest(r:CommercialRequest){this.selectedId=r.id;this.reply='';this.commercial.markThreadRead(r.id);}
 async sendReply(){const p=this.profile(),r=this.selected,text=this.reply.trim();if(!p||!r||!this.canReply||!text||this.busy)return;this.busy=true;this.error='';try{const parent=doc(db,'clientes',p.clienteId,'solicitudesPlan',r.id),batch=writeBatch(db);batch.set(doc(collection(parent,'mensajes')),{autor:'cliente',autorNombre:p.nombre,mensaje:text,adjunto:null,creadoEn:serverTimestamp()});batch.update(parent,{ultimoMensajeCliente:text,ultimoMensajeClienteAdjunto:null,ultimoMensajeClienteEn:serverTimestamp(),actualizadoEn:serverTimestamp()});await batch.commit();this.reply='';this.message='Mensaje enviado al Master.';}catch{this.error='No fue posible enviar el mensaje.';}finally{this.busy=false;}}
 async receipt(event:Event){const p=this.profile(),r=this.selected,input=event.target as HTMLInputElement,file=input.files?.[0];input.value='';if(!p||!r||!this.canReply||!file||this.busy)return;if(file.size>10*1024*1024||!['image/jpeg','image/png','image/webp','application/pdf'].includes(file.type)){this.error='Usa una imagen o PDF de máximo 10 MB.';return;}this.busy=true;this.error='';try{const path='clientes/'+p.clienteId+'/solicitudesPlan/'+r.id+'/comprobantes/'+Date.now()+'-'+file.name.replace(/[^a-zA-Z0-9._-]/g,'_');const f=ref(storage,path);await uploadBytes(f,file);const url=await getDownloadURL(f);await updateDoc(doc(db,'clientes',p.clienteId,'solicitudesPlan',r.id),{comprobantePago:{nombre:file.name,url,storagePath:path,subidoEn:serverTimestamp()},estadoPago:'comprobante_enviado',actualizadoEn:serverTimestamp()});this.message='Comprobante enviado al Master.';}catch{this.error='No se pudo subir el comprobante.';}finally{this.busy=false;}}
 back(){void this.router.navigateByUrl('/dashboard');}
 navigate(path:string){void this.router.navigateByUrl(path);}
}
