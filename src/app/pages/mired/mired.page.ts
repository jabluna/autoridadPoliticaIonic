import {CrearEtiquetaComponent} from '../../core/crear-etiqueta.component';
import { combinarEtiquetas } from '../../core/etiquetas';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { IonContent, IonIcon, IonSpinner } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { arrowBackOutline, chevronBackOutline, chevronForwardOutline, peopleOutline, personAddOutline, searchOutline, layersOutline, gridOutline, listOutline, closeOutline, refreshOutline, locationOutline, callOutline, mailOutline, menuOutline, personOutline } from 'ionicons/icons';
import { collection, doc, getDoc, getDocs, getCountFromServer, orderBy, limit, onSnapshot, query, where, setDoc, updateDoc, deleteDoc, serverTimestamp, writeBatch, runTransaction, increment, type Unsubscribe, type DocumentData, type DocumentSnapshot } from 'firebase/firestore';
import { AuthService } from '../../core/auth.service';
import { db, rtdb } from '../../core/firebase';
import { get, ref } from 'firebase/database';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, createUserWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail, signOut } from 'firebase/auth';
import { firebaseConfig, storage } from '../../core/firebase';
import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage';

interface Campaign {id:string;nombreCampana:string;estado:string;metaVotos?:number;departamento?:string;municipio?:string;}
interface Leader {identificacion?:string;edad?:number|null;puntuacion?:number;id:string;nombre:string;apellido:string;email:string;telefono:string;ciudad:string;departamento:string;padreId:string|null;nivel:number;estado:string;fotoUrl?:string;estimacionVotos:number;votosEstimadosSubarbol:number;votosRealesSubarbol:number;etiquetaId:string;multinodo?:boolean;}
interface Person {responsableNombre?:string;reunionEstado?:string;reunionId?:string;fechaReunion?:string;lugarReunion?:string;identificacion?:string;departamento?:string;responsableId?:string|null;id:string;nombre:string;apellido:string;telefono:string;email:string;ciudad:string;etiquetaId:string;observaciones:string;}
@Component({selector:'app-mi-red',standalone:true,imports:[FormsModule,IonContent,IonIcon,IonSpinner,CrearEtiquetaComponent],templateUrl:'./mired.page.html',styleUrls:['./mired.page.scss']})
export class MiRedPage implements OnInit,OnDestroy {
 readonly profile=this.access.profile;
 levelsAllowed=1;campaigns:Campaign[]=[];campaignId='';rootName='';
 private rootContact={email:'',telefono:'',ciudad:'',departamento:'',fotoUrl:''};focusId:string|null=null;focus:Leader|null=null;leaders:Leader[]=[];people:Person[]=[];
 labels:Record<string,{nombre:string;color:string}>={};view:'grafica'|'tabla'|'comunidad'='grafica';search='';page=1;pageSize=10;
 stats:Record<string,{votos:number;directos:number;profundidad:number}>={};meetingStats:Record<string,{cantidad:number;personas:number}>={};statsReady=false;
 loading=true;branchLoading=false;peopleLoading=false;error='';menuOpen=false;detail:Leader|null=null;actionsFor:Leader|null=null;notesFor:Leader|null=null;notes:Array<{id:string;texto:string;fecha:Date|null}>=[];noteText='';editingNoteId='';notesBusy=false;peopleOwner:string|null=null;message='';
 leaderFormOpen=false;editingLeader:Leader|null=null;private leaderEditIdentity='';private leaderEditCampaign='';leaderFromPerson:Person|null=null;leaderParentId:string|null=null;leaderBusy=false;leaderPhoto:File|null=null;leaderPhotoPreview='';leaderForm={nombre:'',apellido:'',email:'',telefono:'',identificacion:'',departamento:'',ciudad:'',edad:'',password:'',multinodo:true,etiquetaId:'',estimacionVotos:0};
 personFormOpen=false;personBusy=false;personOwner:string|null=null;personForm={nombre:'',apellido:'',email:'',telefono:'',identificacion:'',departamento:'',ciudad:'',etiquetaId:'',observaciones:'',fechaReunion:'',lugarReunion:''};catalog:Record<string,Record<string,unknown>>={};catalogError='';meetingsData:Array<{id:string;responsableId:string|null;fecha:string;lugar:string;estado:string;cantidad:number;departamento:string;ciudad:string;created:number;aportes:Record<string,number>}>=[];
 leaderLabelCreated(e:{id:string;nombre:string;color:string}){this.labels={...this.labels,[e.id]:{nombre:e.nombre,color:e.color}};this.leaderForm.etiquetaId=e.id;}
 get labelEntries():Array<{key:string;value:{nombre:string;color:string}}>{return Object.entries(this.labels).map(([key,value])=>({key,value}));}
 get departments():string[]{return Object.keys(this.catalog).sort((a,b)=>a.localeCompare(b,'es'));}
 get cities():string[]{return Object.keys(this.catalog[this.personForm.departamento]||{}).sort((a,b)=>a.localeCompare(b,'es'));}
 private subscriptions:Unsubscribe[]=[];private branchSubs:Unsubscribe[]=[];
 constructor(private readonly access:AuthService,private readonly router:Router,private readonly route:ActivatedRoute){addIcons({arrowBackOutline,chevronBackOutline,chevronForwardOutline,peopleOutline,personAddOutline,searchOutline,layersOutline,gridOutline,listOutline,closeOutline,refreshOutline,locationOutline,callOutline,mailOutline,menuOutline,personOutline});}
 get isOwner():boolean{return this.profile()?.rol==='cliente_admin';}
 get canInviteLeader():boolean{return this.isOwner||this.focus?.multinodo!==false&&!!this.focusId;}
 canRegisterUnder(n:Leader):boolean{return this.canAccessNode(n.id==='gerencia'?null:n.id)&&n.multinodo!==false;}

 accessStatus:{email:string;emailVerified:boolean;initialPending:boolean;expires:number|null;canResend:boolean;canRecover:boolean}|null=null;
 accessBusy=false;accessFeedback='';private accessSeq=0;
 canManageAccess(n:Leader):boolean{return n.id!=='gerencia'&&n.estado==='activo'&&(this.isOwner||n.padreId===this.profile()?.nodoId);}
 openActions(n:Leader){this.actionsFor=n;this.accessStatus=null;this.accessFeedback='';this.accessBusy=false;this.accessSeq++;if(this.canManageAccess(n))void this.checkLeaderAccess(n);}
 private async accessRequest(n:Leader,action:string){const user=getAuth().currentUser;if(!user)throw Error('Sesión requerida.');const response=await fetch('https://autoridad-politica-web--autoridadpolitica.us-central1.hosted.app/api/lideres/invitacion',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+await user.getIdToken()},body:JSON.stringify({action,campanaId:this.campaignId,nodoId:n.id}),cache:'no-store'});const data=await response.json();if(!response.ok)throw Error(data.error||'No fue posible consultar el acceso.');return data;}
 async checkLeaderAccess(n:Leader){if(!this.canManageAccess(n)||this.accessBusy)return;const seq=++this.accessSeq;this.accessBusy=true;this.accessFeedback='';try{const s=await this.accessRequest(n,'status');if(seq===this.accessSeq&&this.actionsFor?.id===n.id)this.accessStatus=s;}catch(e){if(seq===this.accessSeq){this.accessStatus=null;this.accessFeedback=e instanceof Error?e.message:'No se pudo consultar.';}}finally{if(seq===this.accessSeq)this.accessBusy=false;}}
 async resendLeaderAccess(n:Leader){if(!this.canManageAccess(n)||this.accessBusy||!confirm('¿Generar una nueva invitación? La clave temporal anterior dejará de funcionar.'))return;const seq=++this.accessSeq;this.accessBusy=true;this.accessFeedback='';try{const data=await this.accessRequest(n,'resend');if(typeof data.url!=='string'||!data.url.startsWith('https://wa.me/'))throw Error('Invitación no disponible.');window.location.assign(data.url);if(seq===this.accessSeq){this.accessStatus=await this.accessRequest(n,'status');this.accessFeedback='Invitación preparada en WhatsApp.';}}catch(e){if(seq===this.accessSeq)this.accessFeedback=e instanceof Error?e.message:'No se pudo reenviar.';}finally{if(seq===this.accessSeq)this.accessBusy=false;}}
 async recoverLeaderAccess(n:Leader){if(!this.canManageAccess(n)||this.accessBusy||!confirm('¿Enviar instrucciones de recuperación al correo registrado del líder?'))return;const seq=++this.accessSeq;this.accessBusy=true;this.accessFeedback='';try{const data=await this.accessRequest(n,'status');if(!data.canRecover)throw Error('El líder todavía debe activar su acceso.');await sendPasswordResetEmail(getAuth(),data.email);if(seq===this.accessSeq)this.accessFeedback='Instrucciones enviadas al correo del líder.';}catch(e){if(seq===this.accessSeq)this.accessFeedback=e instanceof Error?e.message:'No se pudo enviar la recuperación.';}finally{if(seq===this.accessSeq)this.accessBusy=false;}}
 accessExpired(v:number|null):boolean{return !!v&&v<=Date.now();}
 accessDate(v:number|null):string{return v?new Date(v).toLocaleString('es-CO'):'';}
 get rootId():string|null{return this.isOwner?null:(this.profile()?.nodoId||null);}
 get selectedCampaign():Campaign|undefined{return this.campaigns.find(x=>x.id===this.campaignId);}
 searchMode:'global'|'local'|null=null;
 toggleSearch(mode:'global'|'local'):void{const next=this.searchMode===mode?null:mode;this.clearGlobalSearch();this.search='';this.page=1;this.personPage=1;this.searchMode=next;}
 globalSearch='';globalResults:Leader[]=[];globalSearching=false;globalSearchError='';private globalSeq=0;private globalTimer:ReturnType<typeof setTimeout>|undefined;
 clearGlobalSearch():void{clearTimeout(this.globalTimer);this.globalSeq++;this.globalSearch='';this.globalResults=[];this.globalSearching=false;this.globalSearchError='';}
 searchGlobal(value:string):void{this.clearGlobalSearch();this.globalSearch=value;const term=value.trim(),p=this.profile(),campaign=this.campaignId;if(term.length<2||!p||!campaign||!this.isOwner)return;const seq=this.globalSeq;this.globalSearching=true;this.globalTimer=setTimeout(async()=>{try{const nodes=collection(db,'clientes',p.clienteId,'campanas',campaign,'nodos');const variants=[...new Set([term,term.toLowerCase(),term.charAt(0).toUpperCase()+term.slice(1).toLowerCase()])];const results=await Promise.all(variants.flatMap(prefix=>['nombre','apellido'].map(field=>getDocs(query(nodes,orderBy(field),where(field,'>=',prefix),where(field,'<=',prefix+'\uf8ff'),limit(12))))));const unique=new Map<string,Leader>();for(const snap of results)for(const d of snap.docs){const n={...d.data(),id:d.id} as Leader;if(n.estado!=='inactivo')unique.set(n.id,n);}if(seq===this.globalSeq&&campaign===this.campaignId)this.globalResults=[...unique.values()].sort((a,b)=>this.fullName(a).localeCompare(this.fullName(b),'es')).slice(0,24);}catch{if(seq===this.globalSeq)this.globalSearchError='No se pudo buscar en la red.';}finally{if(seq===this.globalSeq)this.globalSearching=false;}},300);}
 openGlobalResult(n:Leader):void{this.searchMode=null;this.clearGlobalSearch();this.openNode(n.id);}
 get visibleLeaders():Leader[]{const norm=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();const q=norm(this.search.trim());return this.leaders.filter(x=>!q||norm([this.fullName(x),x.ciudad,x.email,x.telefono].join(' ')).includes(q));}
 get pagedLeaders():Leader[]{return this.visibleLeaders.slice((this.page-1)*this.pageSize,this.page*this.pageSize);}
 get totalPages():number{return Math.max(1,Math.ceil(this.visibleLeaders.length/this.pageSize));}
 consolidated=false;filtersOpen=false;filters={departamento:'',municipio:'',responsable:'',lugar:'',desde:'',hasta:'',estado:''};
 resetFilters(){this.filters={departamento:'',municipio:'',responsable:'',lugar:'',desde:'',hasta:'',estado:''};this.search='';this.personPage=1;}
 filterOptions(key:'departamento'|'ciudad'|'responsableNombre'){return [...new Set(this.people.filter(p=>key!=='ciudad'||!this.filters.departamento||p.departamento===this.filters.departamento).map(p=>p[key]||'').filter(Boolean))].sort((a,b)=>a.localeCompare(b,'es'));}
 async loadConsolidated(reset=true){const p=this.profile();if(!p||!this.isOwner||!this.campaignId)return;const v=++this.personReadVersion;this.consolidated=true;this.view='comunidad';this.peopleLoading=true;if(reset){this.selectedMeetingFilter='';this.meetingPage=1;this.resetFilters();this.people=[];}try{const base=['clientes',p.clienteId,'campanas',this.campaignId] as const;const [nodes,meetings]=await Promise.all([getDocs(collection(db,...base,'nodos')),getDocs(collection(db,...base,'reuniones'))]);const map=new Map(meetings.docs.map(d=>[d.id,d.data()]));const owners=[{id:null as string|null,nombre:this.rootName},...nodes.docs.map(d=>({id:d.id,nombre:this.fullName(d.data() as Leader)}))];const rows:Person[]=[];for(let i=0;i<owners.length;i+=6){if(v!==this.personReadVersion)return;await Promise.all(owners.slice(i,i+6).map(async o=>{const col=o.id?collection(db,...base,'nodos',o.id,'personas'):collection(db,...base,'personasRaiz');const s=await getDocs(col);for(const d of s.docs){const data=d.data() as Person;rows.push({...data,id:d.id,responsableId:o.id,responsableNombre:o.nombre,reunionEstado:String(map.get(data.reunionId||'')?.['estado']||'')});}}));}if(v===this.personReadVersion){this.people=rows.sort((a,b)=>this.fullName(a).localeCompare(this.fullName(b),'es'));this.personPage=Math.min(this.personPage,this.personPages);}}catch(e){if(v===this.personReadVersion)this.error=e instanceof Error?e.message:'No se pudo consultar el consolidado.';}finally{if(v===this.personReadVersion)this.peopleLoading=false;}}
 refreshPeople(){return this.consolidated?this.loadConsolidated(false):this.loadPeopleFor(this.peopleOwner,false);}
 personPage=1;personEdit:Person|null=null;personEditBusy=false;personReadVersion=0;personReturnFocus:string|null=null;
 get visiblePeople():Person[]{const norm=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();const terms=norm(this.search.trim()).split(/\s+/).filter(Boolean);return this.people.filter(x=>{const value=norm([x.nombre,x.apellido,x.ciudad,x.departamento,x.telefono,x.email,x.identificacion,x.fechaReunion,x.lugarReunion,x.responsableNombre,x.reunionEstado].join(' '));const f=this.filters;return (!this.consolidated||!this.selectedMeetingFilter||x.reunionId===this.selectedMeetingFilter)&&terms.every(t=>value.includes(t))&&(!this.consolidated||((!f.departamento||x.departamento===f.departamento)&&(!f.municipio||x.ciudad===f.municipio)&&(!f.responsable||x.responsableNombre===f.responsable)&&(!f.lugar||norm(x.lugarReunion||'').includes(norm(f.lugar)))&&(!f.estado||x.reunionEstado===f.estado)&&(!f.desde||!!x.fechaReunion&&x.fechaReunion>=f.desde)&&(!f.hasta||!!x.fechaReunion&&x.fechaReunion<=f.hasta)));});}
 get editCities():string[]{return Object.keys(this.catalog[this.personEdit?.departamento||'']||{}).sort((a,b)=>a.localeCompare(b,'es'));}
 get personPages(){return Math.max(1,Math.ceil(this.visiblePeople.length/10));}
 get pagedPeople(){return this.visiblePeople.slice((this.personPage-1)*10,this.personPage*10);}

 get rootLeader():Leader|null {
  if(this.focus && this.canAccessNode(this.focus.id))return this.focus;
  if(!this.isOwner||this.focusId)return null;
  const parts=this.rootName.trim().split(/\s+/);
  return {id:'gerencia',nombre:parts[0]||'Gerencia',apellido:parts.slice(1).join(' '),...this.rootContact,padreId:null,nivel:1,estado:'activo',estimacionVotos:Number(this.selectedCampaign?.metaVotos||0),votosEstimadosSubarbol:0,votosRealesSubarbol:0,etiquetaId:'',multinodo:true};
 }
 get ownerName():string{return this.focus&&this.canAccessNode(this.focus.id)?this.fullName(this.focus):this.isOwner&&!this.focusId?this.rootName:this.profile()?.nombre||'Mi red';}
 get displayedNetworkCards():Leader[]{const root=this.rootLeader;return root?[root,...this.visibleLeaders.filter(n=>this.canAccessNode(n.id))]:[];}
 private scopeNodes=new Map<string,Leader>();
 private scopeVersion=0;
 private scopeTimer:ReturnType<typeof setTimeout>|undefined;
 private loadedIdentity='';
 private get identity():string{const p=this.profile();return p?[p.uid,p.rol,p.clienteId,p.campanaId||'',p.nodoId||''].join(':'):'';}
 canAccessNode(id:string|null):boolean{return this.isOwner||!!id&&this.loadedIdentity===this.identity&&this.scopeNodes.has(id);}
 get canGoUp():boolean{return !!this.focusId&&!!this.focus&&(this.isOwner||this.focusId!==this.rootId&&this.canAccessNode(this.focus.padreId));}
 get totalEstimate():number{return this.leaders.reduce((n,x)=>n+Number(x.estimacionVotos||0),0);}
 fullName(x:{nombre:string;apellido:string}):string{return [x.nombre,x.apellido].filter(Boolean).join(' ').trim();}
 stat(n:Leader){return this.stats[n.id]||{votos:0,directos:0,profundidad:0};}
 gap(n:Leader){return Number(n.estimacionVotos||0)-this.stat(n).votos;}
 progress(n:Leader){return Number(n.estimacionVotos)>0?Math.round(this.stat(n).votos/Number(n.estimacionVotos)*100):0;}
 meetings(id:string|null){return this.meetingStats[id==='gerencia'?'root':id||'root']||{cantidad:0,personas:0};}
 format(n:number):string{return new Intl.NumberFormat('es-CO').format(n||0);}
 label(id:string):string{return this.labels[id]?.nombre||'Sin etiqueta';}
 ngOnInit():void{void this.load();void this.loadCatalog();}
 ionViewWillEnter():void{if(this.loadedIdentity!==this.identity){void this.load();return;}if(!this.loading)this.openRequestedNode();}
 recruitConversion:{id:string;campaign:string;clienteId:string;creadoPor:string;email:string}|null=null;
 private pendingRecruitRequest='';
 private async openRecruitment(id:string,campaign:string){
  const p=this.profile(),key=campaign+':'+id;if(!p||this.pendingRecruitRequest===key||this.leaderBusy)return;this.pendingRecruitRequest=key;
  try{
   if(!/^[A-Za-z0-9_-]{1,150}$/.test(id)||!this.campaigns.some(x=>x.id===campaign)||(!this.isOwner&&p.campanaId!==campaign))throw Error('Registro no autorizado.');
   if(this.campaignId!==campaign)await this.selectCampaign(campaign);
   const s=await getDoc(doc(db,'clientes',p.clienteId,'campanas',campaign,'reclutados',id)),d=s.data();
   if(!s.exists()||!d||d['consentimiento']!==true||(!this.isOwner&&d['creadoPor']!==p.uid)||this.campaignId!==campaign||this.profile()?.uid!==p.uid)throw Error('El registro no está disponible.');
   const person:Person={id,nombre:String(d['nombre']||''),apellido:String(d['apellido']||''),email:String(d['email']||''),telefono:String(d['telefono']||''),etiquetaId:String(d['etiquetaId']||''),ciudad:'',observaciones:''};
   this.openLeaderForm(this.isOwner?null:this.rootId,person);
   if(this.leaderFormOpen&&this.leaderFromPerson?.id===id)this.recruitConversion={id,campaign,clienteId:p.clienteId,creadoPor:String(d['creadoPor']||''),email:person.email};
  }catch(e){this.error=e instanceof Error?e.message:'No se pudo abrir el registro.';}
  finally{this.pendingRecruitRequest='';void this.router.navigate([],{relativeTo:this.route,queryParams:{reclutado:null,campana:null},queryParamsHandling:'merge',replaceUrl:true});}
 }
 private openRequestedNode():void{const recruit=this.route.snapshot.queryParamMap.get('reclutado');if(recruit){void this.openRecruitment(recruit,this.route.snapshot.queryParamMap.get('campana')||this.campaignId);return;}if(this.route.snapshot.queryParamMap.get('vista')==='personas'&&this.isOwner){if(!this.consolidated&&this.campaignId)void this.loadConsolidated();return;}const id=this.route.snapshot.queryParamMap.get('nodo');if(id&&this.canAccessNode(id)&&id!==this.focusId)this.openNode(id);}
 ngOnDestroy():void{this.scopeVersion++;clearTimeout(this.scopeTimer);this.clearGlobalSearch();this.clearBranch();this.subscriptions.forEach(u=>u());}
 private clearBranch():void{this.branchSubs.forEach(u=>u());this.branchSubs=[];}
 async load():Promise<void>{
  const p=this.profile();if(!p){this.error='No hay sesión activa.';this.loading=false;return;}
  this.loading=true;this.error='';this.loadedIdentity=this.identity;this.scopeVersion++;clearTimeout(this.scopeTimer);this.clearBranch();this.subscriptions.forEach(u=>u());this.subscriptions=[];this.scopeNodes.clear();this.focus=null;this.focusId=null;this.leaders=[];this.backNodes=[];this.detail=null;this.actionsFor=null;this.notesFor=null;this.campaignId='';this.campaigns=[];this.stats={};this.statsReady=false;this.meetingStats={};this.meetingsData=[];this.rootName=p.nombre;this.rootContact={email:'',telefono:'',ciudad:'',departamento:'',fotoUrl:''};
  try{
   const client=await getDoc(doc(db,'clientes',p.clienteId));const clientData=client.data();if(this.isOwner){this.rootName=String(clientData?.['responsable']||clientData?.['nombreCliente']||p.clienteNombre);this.rootContact={email:String(clientData?.['email']||p.email||''),telefono:String(clientData?.['telefono']||''),ciudad:String(clientData?.['ubicacion']?.ciudad||''),departamento:String(clientData?.['ubicacion']?.departamento||''),fotoUrl:''};}this.levelsAllowed=Number(client.data()?.['plan']?.meses??0)>0?Infinity:3;
   if(this.isOwner){const snap=await getDocs(collection(db,'clientes',p.clienteId,'campanas'));this.campaigns=snap.docs.map(x=>({id:x.id,nombreCampana:String(x.data()['nombreCampana']||x.id),estado:String(x.data()['estado']||'inactiva'),metaVotos:Number(x.data()['metaVotos']||0),departamento:String(x.data()['departamento']||''),municipio:String(x.data()['municipio']||'')}));}
   else{this.campaigns=[{id:p.campanaId||'',nombreCampana:'Mi campaña',estado:'activa'}];}
   const labelsRef=collection(db,'clientes',p.clienteId,'etiquetasNodo');
   this.subscriptions.push(onSnapshot(labelsRef,snap=>{this.labels=combinarEtiquetas(snap.docs.map(x=>({id:x.id,nombre:String(x.data()['nombre']||''),color:String(x.data()['color']||'#65c991'),eliminada:x.data()['eliminada']===true})));},()=>{this.labels={};this.error='No se pudieron cargar las etiquetas. Revisa los permisos de Firestore.';}));
   this.campaignId=this.campaigns.find(x=>x.id===localStorage.getItem('ap:campana:'+p.clienteId))?.id||this.campaigns.find(x=>x.estado==='activa')?.id||this.campaigns[0]?.id||'';
   if(this.campaignId){await this.selectCampaign(this.campaignId);this.openRequestedNode();}
  }catch(e){console.error(e);this.error='No fue posible cargar la red. Revisa los permisos de Firebase.';}
  finally{this.loading=false;}
 }
 async selectCampaign(id:string):Promise<void>{this.personReadVersion++;this.consolidated=false;this.personEdit=null;this.peopleLoading=false;this.view='grafica';
  if(!this.campaigns.some(c=>c.id===id)||(!this.isOwner&&id!==this.profile()?.campanaId))return;
  const selectedProfile=this.profile();if(selectedProfile)localStorage.setItem("ap:campana:"+selectedProfile.clienteId,id);
  this.scopeVersion++;clearTimeout(this.scopeTimer);this.scopeNodes.clear();this.campaignId=id;this.clearBranch();this.subscriptions.splice(1).forEach(u=>u());this.statsReady=false;this.stats={};this.meetingStats={};this.meetingsData=[];this.focus=null;this.focusId=null;this.leaders=[];this.backNodes=[];
  const p=this.profile();if(!p||!id)return;
  const base=collection(db,'clientes',p.clienteId,'campanas',id,'nodos');
  if(!this.isOwner){
   this.branchLoading=true;
   try{await this.loadLeaderScope();if(this.canAccessNode(this.rootId))this.openNode(this.rootId,false);else{this.error='Tu nodo de trabajo no está disponible.';this.branchLoading=false;}}
   catch(e){this.scopeNodes.clear();this.statsReady=false;this.branchLoading=false;this.error=e instanceof Error?e.message:'No se pudo cargar tu propia red.';}
   return;
  }
  this.subscriptions.push(onSnapshot(query(base,limit(5001)),snap=>{
   if(snap.size>5000){this.statsReady=false;this.error='La red supera 5.000 líderes; el cálculo debe realizarse en el servidor.';return;}
   const active=snap.docs.map(d=>({...d.data(),id:d.id} as Leader)).filter(n=>n.estado!=='inactivo');
   const byParent=new Map<string,Leader[]>();for(const n of active){const key=n.padreId||'';byParent.set(key,[...(byParent.get(key)||[]),n]);}
   const computed:typeof this.stats={};const visiting=new Set<string>();
   const compute=(n:Leader):{votos:number;directos:number;profundidad:number}=>{
    if(computed[n.id])return computed[n.id];if(visiting.has(n.id))throw Error('Jerarquía circular detectada.');
    visiting.add(n.id);const direct=byParent.get(n.id)||[];let votos=n.multinodo===false?Math.max(1,Number(n.estimacionVotos)||1):1;let profundidad=0;
    for(const child of direct){const stat=compute(child);votos+=stat.votos;profundidad=Math.max(profundidad,1+stat.profundidad);}
    visiting.delete(n.id);return computed[n.id]={votos,directos:direct.length,profundidad};
   };
   try{for(const n of active)compute(n);const direct=byParent.get('')||[];computed['gerencia']={votos:direct.reduce((sum,n)=>sum+computed[n.id].votos,0),directos:direct.length,profundidad:direct.reduce((max,n)=>Math.max(max,1+computed[n.id].profundidad),0)};this.stats=computed;this.statsReady=true;}
   catch(e){this.statsReady=false;this.error=e instanceof Error?e.message:'Error calculando la red.';}
  },()=>{this.error='No se pudo calcular la estructura de la red.';}));
  this.subscriptions.push(onSnapshot(query(collection(db,'clientes',p.clienteId,'campanas',id,'reuniones'),limit(5001)),snap=>{
   this.meetingsData=snap.docs.map(d=>({id:d.id,responsableId:d.data()['responsableId']||null,fecha:String(d.data()['fecha']||''),lugar:String(d.data()['lugar']||''),estado:String(d.data()['estado']||''),cantidad:Number(d.data()['cantidad']||0),departamento:String(d.data()['departamento']||''),ciudad:String(d.data()['ciudad']||''),created:d.data()['creadoEn']?.toMillis?.()||0,aportes:d.data()['aportes']||{}}));
   const result:typeof this.meetingStats={};for(const row of snap.docs){const data=row.data();if(!(Number(data['cantidad'])>0))continue;const contributions=data['aportes']||{[String(data['responsableId']||'root')]:Number(data['cantidad']||0)};for(const [key,value] of Object.entries(contributions)){const count=Number(value);if(count<=0)continue;const old=result[key]||{cantidad:0,personas:0};result[key]={cantidad:old.cantidad+1,personas:old.personas+count};}}this.meetingStats=result;
  },()=>{this.error='No se pudieron cargar las reuniones.';}));
  this.openNode(this.rootId);
 }
 // Leaders never query the complete campaign. Traverse from their verified node downwards.
 private async loadLeaderScope():Promise<void>{
  const p=this.profile(),root=this.rootId,campaign=this.campaignId;
  if(!p||p.rol!=='red_usuario'||!root||campaign!==p.campanaId||this.loadedIdentity!==this.identity)throw Error('No tienes un nodo de trabajo autorizado.');
  const version=++this.scopeVersion;
  const base=collection(db,'clientes',p.clienteId,'campanas',campaign,'nodos');
  const own=await getDoc(doc(base,root));
  if(!own.exists()||own.data()['estado']==='inactivo'||own.data()['uid']!==p.uid)throw Error('Tu nodo de trabajo no está activo.');
  const scoped=new Map<string,Leader>([[root,{...own.data(),id:root} as Leader]]);
  let frontier=[root];
  while(frontier.length){
   const next:string[]=[];
   for(let i=0;i<frontier.length;i+=10){
    const parents=frontier.slice(i,i+10);
    const results=await Promise.all(parents.map(parent=>getDocs(query(base,where('padreId','==',parent)))));
    if(version!==this.scopeVersion||this.loadedIdentity!==this.identity)return;
    for(const snap of results)for(const d of snap.docs){
     const n={...d.data(),id:d.id} as Leader;
     if(n.estado==='inactivo'||!n.padreId||!parents.includes(n.padreId)||scoped.has(n.id))continue;
     scoped.set(n.id,n);next.push(n.id);
     if(scoped.size>5000)throw Error('Tu red supera el límite de consulta local de 5.000 líderes.');
    }
   }
   frontier=next;
  }
  if(version!==this.scopeVersion||this.loadedIdentity!==this.identity)return;
  const byParent=new Map<string,Leader[]>();
  for(const n of scoped.values())if(n.id!==root&&n.padreId){byParent.set(n.padreId,[...(byParent.get(n.padreId)||[]),n]);}
  const computed:typeof this.stats={};
  const compute=(n:Leader):{votos:number;directos:number;profundidad:number}=>{
   let votos=n.multinodo===false?Math.max(1,Number(n.estimacionVotos)||1):1,profundidad=0;
   const children=byParent.get(n.id)||[];
   for(const child of children){const sub=compute(child);votos+=sub.votos;profundidad=Math.max(profundidad,1+sub.profundidad);}
   return computed[n.id]={votos,directos:children.length,profundidad};
  };
  compute(scoped.get(root)!);
  this.scopeNodes=scoped;this.stats=computed;this.statsReady=true;
  if(this.focusId&&!scoped.has(this.focusId)){this.backNodes=[];this.openNode(root,false);}
  else if(this.focusId){
   this.focus=scoped.get(this.focusId)||null;
   this.leaders=(byParent.get(this.focusId)||[]).sort((a,b)=>this.fullName(a).localeCompare(this.fullName(b),'es'));
  }
  // Meeting counters only for leaders of this branch; no general campaign query.
  const counters:typeof this.meetingStats={};
  const ids=[...scoped.keys()];
  try{
   for(let i=0;i<ids.length;i+=10){
    const chunk=ids.slice(i,i+10);
    const snaps=await Promise.all(chunk.map(uid=>getDocs(query(collection(db,'clientes',p.clienteId,'campanas',campaign,'reuniones'),where('responsableId','==',uid)))));
    if(version!==this.scopeVersion||this.loadedIdentity!==this.identity)return;
    for(const snap of snaps)for(const d of snap.docs){
     const data=d.data();const contributions=data['aportes']||{[String(data['responsableId']||'')]:Number(data['cantidad']||0)};
     for(const [key,value] of Object.entries(contributions)){const count=Number(value);if(!scoped.has(key)||!(count>0))continue;const old=counters[key]||{cantidad:0,personas:0};counters[key]={cantidad:old.cantidad+1,personas:old.personas+count};}
    }
   }
   if(version===this.scopeVersion)this.meetingStats=counters;
  }catch{if(version===this.scopeVersion)this.meetingStats={};}
 }
 private scheduleScopeRefresh():void{
  if(this.isOwner)return;
  clearTimeout(this.scopeTimer);
  this.scopeTimer=setTimeout(()=>{void this.loadLeaderScope().catch(()=>{this.statsReady=false;this.scopeNodes.clear();this.focus=null;this.leaders=[];this.error='No se pudo validar tu red. Actualiza para volver a intentarlo.';});},250);
 }
 private backNodes:(string|null)[]=[];
 handleBack():boolean{
  if(this.personEdit){if(!this.personEditBusy)this.personEdit=null;return true;}
  if(this.personFormOpen){if(!this.personBusy)this.personFormOpen=false;return true;}
  if(this.leaderFormOpen){if(!this.leaderBusy)this.leaderFormOpen=false;return true;}
  if(this.notesFor){this.notesFor=null;return true;}
  if(this.actionsFor){this.actionsFor=null;return true;}
  if(this.detail){this.detail=null;return true;}
  if(this.menuOpen){this.menuOpen=false;return true;}
  if(this.searchMode){this.toggleSearch(this.searchMode);return true;}
  if(this.view==='comunidad'){this.backFromPeople();return true;}
  if(this.backNodes.length){this.openNode(this.backNodes.pop()!,false);return true;}
  return false;
 }
 openNode(id:string|null,remember=true):void{this.clearGlobalSearch();
  const p=this.profile();if(!p||!this.campaignId)return;
  if(id==='gerencia')id=null;
  if(!this.canAccessNode(id)){this.error='Solo puedes consultar tu propio nivel y sus descendientes.';return;}
  if(remember&&id!==this.focusId&&!this.loading&&this.canAccessNode(this.focusId))this.backNodes.push(this.focusId);
  this.clearBranch();this.focusId=id;this.focus=null;this.leaders=[];this.people=[];this.page=1;this.search='';this.view='grafica';this.branchLoading=true;this.error='';
  const nodes=collection(db,'clientes',p.clienteId,'campanas',this.campaignId,'nodos');
  if(id){
   this.branchSubs.push(onSnapshot(doc(nodes,id),s=>{if(this.focusId!==id||this.loadedIdentity!==this.identity)return;if(!s.exists()||s.data()['estado']==='inactivo'||(!this.isOwner&&(!this.canAccessNode(id)||(id===this.rootId?s.data()['uid']!==p.uid:s.data()['padreId']!==this.scopeNodes.get(id)?.padreId)))){this.focus=null;this.leaders=[];this.error='Este nodo no está disponible en tu red.';if(!this.isOwner)this.scheduleScopeRefresh();return;}this.focus={...s.data(),id:s.id} as Leader;},()=>{this.focus=null;this.leaders=[];this.error='No se pudo consultar el líder.';}));
  }
  this.branchSubs.push(onSnapshot(query(nodes,where('padreId','==',id)),snap=>{if(this.focusId!==id||this.loadedIdentity!==this.identity)return;this.leaders=snap.docs.map(x=>({...x.data(),id:x.id} as Leader)).filter(x=>x.estado!=='inactivo'&&this.canAccessNode(x.id)).sort((a,b)=>this.fullName(a).localeCompare(this.fullName(b),'es'));this.branchLoading=false;if(!this.isOwner)this.scheduleScopeRefresh();},()=>{this.branchLoading=false;this.error='No se pudo consultar esta rama de la red.';}));
 }
 parent():void{if(!this.canGoUp)return;this.backNodes=[];this.openNode(this.focus?.padreId||null,false);}
 showPeople():void{this.personReturnFocus=this.focusId;void this.loadPeopleFor(this.focusId);}
 openPeopleFor(n:Leader):void{this.actionsFor=null;this.personReturnFocus=this.focusId;void this.loadPeopleFor(n.id==='gerencia'?null:n.id);}
 backFromPeople(){this.consolidated=false;this.view='grafica';this.search='';this.personReadVersion++;this.peopleLoading=false;}
 async loadPeopleFor(owner:string|null,reset=true):Promise<void>{const p=this.profile();if(!p||!this.campaignId||!this.isOwner)return;const v=++this.personReadVersion;this.consolidated=false;this.peopleOwner=owner;this.view='comunidad';if(reset){this.search='';this.personPage=1;this.people=[];}this.peopleLoading=true;try{const base=['clientes',p.clienteId,'campanas',this.campaignId] as const;const path=owner?collection(db,...base,'nodos',owner,'personas'):collection(db,...base,'personasRaiz');const s=await getDocs(path);if(v===this.personReadVersion){this.people=s.docs.map(d=>({...d.data(),id:d.id} as Person));this.personPage=Math.min(this.personPage,this.personPages);}}catch{if(v===this.personReadVersion)this.error='No se pudieron consultar las personas.';}finally{if(v===this.personReadVersion)this.peopleLoading=false;}}
 editPerson(p:Person){if(this.isOwner&&!this.personEditBusy)this.personEdit={...p};}
 async savePersonEdit(){const p=this.profile(),f=this.personEdit,owner=this.consolidated?(this.personEdit?.responsableId??null):this.peopleOwner;if(!p||!f||!this.isOwner||this.personEditBusy||!f.nombre.trim()||!f.apellido.trim())return;this.personEditBusy=true;try{const base=['clientes',p.clienteId,'campanas',this.campaignId] as const;const col=owner?collection(db,...base,'nodos',owner,'personas'):collection(db,...base,'personasRaiz');await updateDoc(doc(col,f.id),{nombre:f.nombre.trim(),apellido:f.apellido.trim(),identificacion:f.identificacion||'',telefono:f.telefono||'',email:(f.email||'').trim().toLowerCase(),departamento:f.departamento||'',ciudad:f.ciudad||'',etiquetaId:f.etiquetaId||'',observaciones:f.observaciones||'',actualizadoEn:serverTimestamp()});this.personEdit=null;await this.refreshPeople();this.message='Persona actualizada.';}catch(e){this.error=e instanceof Error?e.message:'No se pudo editar.';}finally{this.personEditBusy=false;}}
 async removePerson(person:Person){const p=this.profile(),owner=this.consolidated?(person.responsableId??null):this.peopleOwner;if(!p||!this.isOwner||this.personEditBusy||!window.confirm('¿Eliminar el registro de '+this.fullName(person)+'?'))return;this.personEditBusy=true;try{const base=['clientes',p.clienteId,'campanas',this.campaignId] as const;const col=owner?collection(db,...base,'nodos',owner,'personas'):collection(db,...base,'personasRaiz');const ref=doc(col,person.id),snap=await getDoc(ref);if(!snap.exists())throw Error('El registro ya no existe.');const batch=writeBatch(db);batch.delete(ref);let cursor=owner;const seen=new Set<string>();while(cursor){if(seen.has(cursor)||seen.size>=30)throw Error('Jerarquía inconsistente.');seen.add(cursor);const n=doc(db,...base,'nodos',cursor);const s=await getDoc(n);if(!s.exists())throw Error('Responsable no encontrado.');batch.update(n,{votosRealesSubarbol:increment(-1)});cursor=s.data()['padreId']||null;}batch.set(doc(db,...base,'metricas','red'),{registros:increment(-1)},{merge:true});const reunionId=snap.data()['reunionId'];if(reunionId){const m=doc(db,...base,'reuniones',reunionId);if((await getDoc(m)).exists()){const ms=await getDoc(m);const md=ms.data()||{};const aportes={...(md['aportes']||{[String(md['responsableId']||'root')]:Number(md['cantidad']||0)})};const key=owner||'root';aportes[key]=Math.max(0,Number(aportes[key]||0)-1);batch.update(m,{cantidad:increment(-1),aportes});}}await batch.commit();await this.refreshPeople();this.message='Persona eliminada.';}catch(e){this.error=e instanceof Error?e.message:'No se pudo eliminar.';}finally{this.personEditBusy=false;}}
 async openNotes(n:Leader):Promise<void>{const p=this.profile();if(!p||!this.canAccessNode(n.id==='gerencia'?null:n.id))return;this.actionsFor=null;this.notesFor=n;this.notes=[];this.noteText='';this.editingNoteId='';this.notesBusy=true;try{const s=await getDocs(collection(db,'clientes',p.clienteId,'campanas',this.campaignId,'nodos',n.id,'notas'));this.notes=s.docs.map(d=>({id:d.id,texto:String(d.data()['texto']||''),fecha:d.data()['fecha']?.toDate?.()||null})).sort((a,b)=>(b.fecha?.getTime()||0)-(a.fecha?.getTime()||0));}catch{this.error='No se pudieron consultar los comentarios.';}finally{this.notesBusy=false;}}
 async saveNote():Promise<void>{const p=this.profile(),n=this.notesFor;if(!p||!n||!this.noteText.trim()||this.notesBusy)return;this.notesBusy=true;try{const col=collection(db,'clientes',p.clienteId,'campanas',this.campaignId,'nodos',n.id,'notas');if(this.editingNoteId)await updateDoc(doc(col,this.editingNoteId),{texto:this.noteText.trim(),fechaEdicion:serverTimestamp()});else await setDoc(doc(col),{texto:this.noteText.trim(),fecha:serverTimestamp(),autorUid:p.uid||''});await this.openNotes(n);this.message='Comentario guardado.';}catch{this.error='No se pudo guardar el comentario.';}finally{this.notesBusy=false;}}
 async deleteNote(id:string):Promise<void>{const p=this.profile(),n=this.notesFor;if(!p||!n||this.notesBusy||!confirm('¿Eliminar este comentario?'))return;this.notesBusy=true;try{await deleteDoc(doc(db,'clientes',p.clienteId,'campanas',this.campaignId,'nodos',n.id,'notas',id));this.notes=this.notes.filter(x=>x.id!==id);this.message='Comentario eliminado.';}catch{this.error='No se pudo eliminar el comentario.';}finally{this.notesBusy=false;}}
 share(n:Leader):void{this.actionsFor=null;const votos=this.stat(n).votos,estimado=Number(n.estimacionVotos||0);const msg='Resumen de la red de '+this.fullName(n)+'\\nVotos de la red: '+this.format(votos)+'\\nEstimado: '+this.format(estimado)+'\\nDiferencia: '+this.format(estimado-votos)+'\\nFecha: '+new Date().toLocaleString('es-CO');window.open('https://wa.me/?text='+encodeURIComponent(msg),'_blank','noopener,noreferrer');}
 openLeaderForm(parent:string|null=this.focusId,person:Person|null=null):void{
  const p=this.profile();
  if(!p||!this.campaignId||!this.canAccessNode(parent))return;
  if(!this.isOwner && (!parent||parent===this.rootId&&this.focus?.multinodo===false)){
   this.message='Este responsable no tiene habilitada la creación de líderes.';return;
  }
  this.recruitConversion=null;this.actionsFor=null;this.editingLeader=null;this.leaderFromPerson=person;this.leaderParentId=parent;this.leaderPhoto=null;this.leaderPhotoPreview='';
  this.leaderForm={nombre:person?.nombre||'',apellido:person?.apellido||'',email:person?.email||'',telefono:person?.telefono||'',identificacion:person?.identificacion||'',departamento:person?.departamento||'',ciudad:person?.ciudad||'',edad:'',password:'',multinodo:true,etiquetaId:person?.etiquetaId||Object.keys(this.labels)[0]||'',estimacionVotos:0};
  this.error='';this.message='';this.leaderFormOpen=true;
 }
 openLeaderEdit(n:Leader):void{
  if(!this.isOwner||!this.campaignId||!n.id||n.id==='gerencia'||n.estado==='inactivo'||this.leaderBusy)return;
  this.actionsFor=null;this.editingLeader={...n};this.leaderEditIdentity=this.identity;this.leaderEditCampaign=this.campaignId;
  this.recruitConversion=null;this.leaderFromPerson=null;this.leaderParentId=n.padreId;this.leaderPhoto=null;this.leaderPhotoPreview=n.fotoUrl||'';
  this.leaderForm={nombre:n.nombre||'',apellido:n.apellido||'',email:n.email||'',telefono:n.telefono||'',identificacion:n.identificacion||'',departamento:n.departamento||'',ciudad:n.ciudad||'',edad:n.edad==null?'':String(n.edad),password:'',multinodo:n.multinodo!==false,etiquetaId:n.etiquetaId||'',estimacionVotos:Number(n.estimacionVotos)||0};
  this.error='';this.message='';this.leaderFormOpen=true;
 }
 private async saveLeaderEdit():Promise<void>{
  const p=this.profile(),n=this.editingLeader,f={...this.leaderForm},campaign=this.leaderEditCampaign,identity=this.leaderEditIdentity,photo=this.leaderPhoto;
  if(!p||!n||!this.isOwner||this.leaderBusy||identity!==this.identity||campaign!==this.campaignId)return;
  this.error='';
  if(!f.nombre.trim()||!f.apellido.trim()||!f.etiquetaId||!this.labels[f.etiquetaId]){this.error='Nombre, apellido y etiqueta válida son obligatorios.';return;}
  const estimate=Number(f.estimacionVotos);
  if(!Number.isSafeInteger(estimate)||estimate<0){this.error='La estimación debe ser un entero no negativo.';return;}
  if(f.edad!==''&&f.edad!=null&&(!Number.isInteger(Number(f.edad))||Number(f.edad)<18||Number(f.edad)>120)){this.error='Ingresa una edad válida entre 18 y 120 años.';return;}
  this.leaderBusy=true;
  const current=()=>this.isOwner&&this.identity===identity&&this.campaignId===campaign;
  try{
   const base=doc(db,'clientes',p.clienteId,'campanas',campaign),nodes=collection(base,'nodos'),nodeRef=doc(nodes,n.id);
   let newPhoto:string|undefined;
   if(photo){
    if(!['image/jpeg','image/png','image/webp'].includes(photo.type)||photo.size>2*1024*1024)throw Error('La foto debe ser JPG, PNG o WebP y pesar máximo 2 MB.');
    const existing=await getDoc(nodeRef);if(!existing.exists()||existing.data()['estado']==='inactivo'||!current())throw Error('El líder no está disponible.');
    const fileRef=storageRef(storage,'clientes/'+p.clienteId+'/campanas/'+campaign+'/lideres/'+n.id+'/foto-'+Date.now());
    await uploadBytes(fileRef,photo,{contentType:photo.type});newPhoto=await getDownloadURL(fileRef);
   }
   if(!current())throw Error('La campaña o sesión cambió.');
   const payload={nombre:f.nombre.trim(),apellido:f.apellido.trim(),telefono:f.telefono.trim(),identificacion:f.identificacion.trim(),departamento:f.departamento.trim(),ciudad:f.ciudad.trim(),edad:f.edad===''||f.edad==null?null:Number(f.edad),etiquetaId:f.etiquetaId,multinodo:f.multinodo,estimacionVotos:estimate};
   await runTransaction(db,async tx=>{
    if(!current())throw Error('La campaña o sesión cambió.');
    const node=await tx.get(nodeRef);
    if(!node.exists()||node.data()['estado']==='inactivo')throw Error('El líder ya no está disponible.');
    const original=node.data();
    const diff=estimate-Number(original['estimacionVotos']||0);
    if(!Number.isSafeInteger(diff))throw Error('La estimación anterior es inconsistente.');
    const parents:string[]=[],seen=new Set<string>([n.id]);let cursor=String(original['padreId']||'');
    if(diff){while(cursor){
     if(seen.has(cursor)||seen.size>=450)throw Error('La jerarquía es inconsistente o demasiado extensa para editar desde la app.');
     seen.add(cursor);
     const parent=await tx.get(doc(nodes,cursor));
     if(!parent.exists()||parent.data()['estado']==='inactivo')throw Error('No se encontró un antecesor activo.');
     parents.push(cursor);cursor=String(parent.data()['padreId']||'');
    }}
    tx.update(nodeRef,{...payload,...(newPhoto!==undefined?{fotoUrl:newPhoto}:{}),...(diff?{votosEstimadosSubarbol:increment(diff)}:{}),actualizadoEn:serverTimestamp()});
    if(diff){for(const id of parents)tx.update(doc(nodes,id),{votosEstimadosSubarbol:increment(diff)});tx.set(doc(base,'metricas','red'),{votosEstimados:increment(diff)},{merge:true});}
   });
   if(!current())return;
   this.leaderFormOpen=false;this.editingLeader=null;this.leaderPhoto=null;this.leaderPhotoPreview='';
   this.message='Líder actualizado correctamente. Su cuenta y su estructura se conservan.';
  }catch(e){if(current())this.error=e instanceof Error?e.message:'No fue posible editar el líder.';}
  finally{this.leaderBusy=false;}
 }
 onLeaderPhoto(event:Event):void{
  const file=(event.target as HTMLInputElement).files?.[0]||null;
  if(!file){this.leaderPhoto=null;this.leaderPhotoPreview=this.editingLeader?.fotoUrl||'';return;}
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>2*1024*1024){
   this.error='La foto debe ser JPG, PNG o WebP y pesar máximo 2 MB.';this.leaderPhoto=null;this.leaderPhotoPreview=this.editingLeader?.fotoUrl||'';return;
  }
  this.leaderPhoto=file;this.error='';
  const reader=new FileReader();
  reader.onload=()=>this.leaderPhotoPreview=typeof reader.result==='string'?reader.result:'';
  reader.readAsDataURL(file);
 }
 openInviteLeader(person:Person):void{if(this.isOwner)this.openLeaderForm(this.consolidated?(person.responsableId??null):this.peopleOwner,person);}
 get leaderCities():string[]{return Object.keys(this.catalog[this.leaderForm.departamento]||{}).sort((a,b)=>a.localeCompare(b,'es'));}
 async submitLeaderInvitation():Promise<void>{
  if(this.editingLeader){await this.saveLeaderEdit();return;}
  const p=this.profile(),f=this.leaderForm,parent=this.leaderParentId,recruit=this.recruitConversion;
  if(!p||!this.campaignId||this.leaderBusy)return;
  this.error='';
  if(!this.isOwner&& !parent){this.error='Un líder solo puede registrar descendientes de su red.';return;}
  if(!f.nombre.trim()||!f.apellido.trim()||!f.email.trim()||!f.etiquetaId||!this.labels[f.etiquetaId]){
   this.error='Nombre, apellido, correo y etiqueta válida son obligatorios.';return;
  }
  if(f.telefono.replace(/\D/g,'').length<8){this.error='Ingresa un WhatsApp válido.';return;}
  const estimate=Number(f.estimacionVotos);
  if(!Number.isSafeInteger(estimate)||estimate<0){this.error='La estimación debe ser un entero no negativo.';return;}
  if(f.edad&&( !Number.isInteger(Number(f.edad))||Number(f.edad)<18||Number(f.edad)>120)){
   this.error='Ingresa una edad válida entre 18 y 120 años.';return;
  }
  this.leaderBusy=true;
  let secondary:ReturnType<typeof initializeApp>|null=null;
  let createdUid='';
  try{
   const base=doc(db,'clientes',p.clienteId,'campanas',this.campaignId);
   const nodes=collection(base,'nodos');
   let parentLevel=1;
   if(parent){
    const parentSnap=await getDoc(doc(nodes,parent));
    if(!parentSnap.exists()||parentSnap.data()['estado']==='inactivo')throw Error('El responsable no está disponible.');
    if(parentSnap.data()['multinodo']===false)throw Error('Este responsable no tiene habilitado multinodo.');
    parentLevel=Number(parentSnap.data()['nivel']||1);
   }
   if(!this.isOwner){
    const rootId=this.rootId;
    if(!rootId||!parent)throw Error('No tienes un nodo habilitado para registrar líderes.');
    const seen=new Set<string>();let cursor:string|null=parent,authorized=false;
    while(cursor){
     if(seen.has(cursor))throw Error('Jerarquía inconsistente.');
     seen.add(cursor);
     if(cursor===rootId){authorized=true;break;}
     const ancestorSnap:DocumentSnapshot<DocumentData> = await getDoc(doc(nodes,String(cursor)));
     const ancestorData:DocumentData|undefined=ancestorSnap.data();
     if(!ancestorSnap.exists()||!ancestorData||ancestorData['estado']==='inactivo')break;
     cursor=String(ancestorData['padreId']||'')||null;
    }
    if(!authorized)throw Error('Solo puedes crear líderes dentro de tu propia red.');
   }
   const clientPlan=await getDoc(doc(db,'clientes',p.clienteId));if(!clientPlan.exists()||clientPlan.data()['estado']==='inactivo'||clientPlan.data()['planActivo']===false)throw Error('Cliente o plan inactivo.');this.levelsAllowed=Number(clientPlan.data()['plan']?.meses??0)>0?Infinity:3;
   const level=parentLevel+1;
   if(level>this.levelsAllowed)throw Error('Se alcanzó el máximo de '+this.levelsAllowed+' niveles contratados.');
   if(Number.isFinite(this.levelsAllowed)){const siblings=await getDocs(query(nodes,where('padreId','==',parent)));if(siblings.docs.filter(d=>d.data()['estado']!=='inactivo').length>=5)throw Error('El plan Free permite máximo 5 líderes directos por responsable.');}
   const ancestors:string[]=[],seen=new Set<string>();let cursor=parent;
   while(cursor){
    if(seen.has(cursor))throw Error('Jerarquía inconsistente.');
    seen.add(cursor);ancestors.push(cursor);
    const snap:DocumentSnapshot<DocumentData>=await getDoc(doc(nodes,String(cursor)));
    const data:DocumentData|undefined=snap.data();
    if(!snap.exists()||!data||data['estado']==='inactivo')throw Error('No se encontró un antecesor activo.');
    cursor=String(data['padreId']||'')||null;
   }
   secondary=initializeApp(firebaseConfig,'crear-lider-'+Date.now()+'-'+Math.random().toString(36).slice(2));
   const secondaryAuth=getAuth(secondary);
   const email=f.email.trim().toLowerCase();
   const credential=await createUserWithEmailAndPassword(secondaryAuth,email,Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join(''));
   createdUid=credential.user.uid;
   const nodeRef=doc(nodes);
   let fotoUrl='';
   if(this.leaderPhoto){const photoRef=storageRef(storage,'clientes/'+p.clienteId+'/campanas/'+this.campaignId+'/lideres/'+nodeRef.id+'/foto-'+Date.now());await uploadBytes(photoRef,this.leaderPhoto,{contentType:this.leaderPhoto.type});fotoUrl=await getDownloadURL(photoRef);}
   const payload={nombre:f.nombre.trim(),apellido:f.apellido.trim(),telefono:f.telefono.trim(),identificacion:f.identificacion.trim(),departamento:f.departamento.trim(),ciudad:f.ciudad.trim(),edad:f.edad?Number(f.edad):null,etiquetaId:f.etiquetaId};
   await runTransaction(db,async tx=>{
    if(recruit){
     if(recruit.campaign!==this.campaignId||recruit.clienteId!==p.clienteId||this.profile()?.uid!==p.uid)throw Error('La sesión o campaña cambió.');
     const sourceRef=doc(base,'reclutados',recruit.id),source=await tx.get(sourceRef),d=source.data();
     if(!source.exists()||!d||d['consentimiento']!==true||d['creadoPor']!==recruit.creadoPor||d['email']!==recruit.email||(!this.isOwner&&d['creadoPor']!==p.uid))throw Error('El registro cambió o ya fue convertido.');
     tx.delete(sourceRef);
    }
   tx.set(nodeRef,{...payload,fotoUrl,multinodo:f.multinodo,estimacionVotos:estimate,votosEstimadosSubarbol:estimate,votosRealesSubarbol:0,email,campanaId:this.campaignId,padreId:parent,nivel:level,uid:createdUid,estado:'activo',creadoEn:serverTimestamp(),actualizadoEn:serverTimestamp()});
   tx.set(doc(db,'usuarios',createdUid),{uid:createdUid,email,nombre:payload.nombre,apellido:payload.apellido,rol:'red_usuario',estado:'activo',clienteId:p.clienteId,campanaId:this.campaignId,nodoId:nodeRef.id,creadoEn:serverTimestamp()});
   for(const id of ancestors)tx.update(doc(nodes,id),{votosEstimadosSubarbol:increment(estimate)});
   tx.set(doc(base,'metricas','red'),{votosEstimados:increment(estimate)},{merge:true});
   });

   let invitationUrl='';
    try{const response=await fetch('https://autoridad-politica-web--autoridadpolitica.us-central1.hosted.app/api/lideres/invitacion',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+await getAuth().currentUser!.getIdToken()},body:JSON.stringify({uid:createdUid})});const data=await response.json();if(!response.ok||typeof data.url!=='string')throw Error('Invitación no disponible');invitationUrl=data.url;}catch{await sendEmailVerification(credential.user).catch(()=>undefined);}
   this.leaderFormOpen=false;this.recruitConversion=null;this.leaderFromPerson=null;this.leaderForm.password='';this.leaderPhoto=null;this.leaderPhotoPreview='';
   this.message=invitationUrl?'Líder creado. Envía la invitación por WhatsApp.':'Líder guardado, pero no se pudo generar la invitación. Puede recuperar su contraseña por correo.';
    if(invitationUrl)window.location.assign(invitationUrl);
  }catch(e){
   console.error('No se pudo crear líder',e);
   this.error=(createdUid?'Authentication pudo crear una cuenta sin finalizar Firestore. Comprueba el usuario antes de volver a intentar. ':'')+(e instanceof Error?e.message:'No fue posible crear el líder.');
  }finally{
   if(secondary){
    const instance=getAuth(secondary);
    await signOut(instance).catch(()=>undefined);
    await deleteApp(secondary).catch(()=>undefined);
   }
   this.leaderBusy=false;
  }
 }
 async loadCatalog():Promise<void>{try{const s=await get(ref(rtdb,'MUNICIPIOPUESTOS'));this.catalog=s.exists()?s.val():{};}catch{this.catalogError='No se pudieron cargar los departamentos y municipios.';}}
 openPersonForm(n:Leader):void{
  if(!this.isOwner){this.message='Los registros de comunidad requieren autorización del administrador.';return;}
  this.actionsFor=null;this.personOwner=n.id==='gerencia'?null:n.id;this.selectedMeetingId='';this.meetingMode=null;this.meetingQuery='';const active=undefined as (typeof this.meetingsData)[number]|undefined;
  const date=new Date();const localDate=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
  this.personForm={nombre:'',apellido:'',email:'',telefono:'',identificacion:'',departamento:active?.departamento||'',ciudad:active?.ciudad||'',etiquetaId:'',observaciones:'',fechaReunion:active?.fecha||localDate,lugarReunion:active?.lugar||''};
  this.personFormOpen=true;this.error='';this.message='';
 }
 meetingMode:'create'|'join'|null=null;meetingQuery='';selectedMeetingId='';
 chooseMeetingMode(mode:'create'|'join'){this.meetingMode=mode;this.selectedMeetingId='';this.meetingQuery='';this.personForm={...this.personForm,lugarReunion:'',departamento:'',ciudad:''};}
 get matchingMeetings(){const q=this.meetingQuery.trim().toLowerCase();return q.length>=2?this.availableMeetings.filter(m=>m.lugar.toLowerCase().includes(q)):[];}
 get availableMeetings(){return this.meetingsData.filter(x=>x.estado==='activa');}
 get activePersonMeeting(){return this.selectedMeetingId?this.meetingsData.find(x=>x.id===this.selectedMeetingId):undefined;}
 get ownsMeeting(){return !!this.activePersonMeeting&&this.activePersonMeeting.responsableId===this.personOwner;}
 loadMeeting(id:string){this.selectedMeetingId=id;const m=this.activePersonMeeting;if(m){this.personForm={...this.personForm,fechaReunion:m.fecha,lugarReunion:m.lugar,departamento:m.departamento,ciudad:m.ciudad};}}
 leaveMeeting(){this.selectedMeetingId='';this.meetingMode=null;this.meetingQuery='';this.personFormOpen=false;}
 async createMeeting(){const p=this.profile(),f=this.personForm;if(!p||!this.isOwner||this.personBusy||this.activePersonMeeting||!f.lugarReunion.trim()||!f.fechaReunion||!f.departamento||!f.ciudad)return;this.personBusy=true;try{const m=doc(collection(db,'clientes',p.clienteId,'campanas',this.campaignId,'reuniones'));await setDoc(m,{responsableId:this.personOwner,fecha:f.fechaReunion,lugar:f.lugarReunion.trim(),departamento:f.departamento,ciudad:f.ciudad,estado:'activa',cantidad:0,aportes:{},creadoEn:serverTimestamp()});this.selectedMeetingId=m.id;}catch(e){this.error=String(e);}finally{this.personBusy=false;}}
 meetingPage=1;meetingFilter={departamento:'',ciudad:'',lider:'',nombre:''};selectedMeetingFilter='';
 get filteredMeetings(){const f=this.meetingFilter;const match=(a:string,b:string)=>a.toLowerCase().includes(b.trim().toLowerCase());return this.meetingsData.filter(m=>{const rows=this.people.filter(p=>p.reunionId===m.id);return match(m.departamento||rows[0]?.departamento||'',f.departamento)&&match(m.ciudad||rows[0]?.ciudad||'',f.ciudad)&&match(m.lugar,f.nombre)&&(!f.lider||rows.some(p=>match(p.responsableNombre||'',f.lider))||this.leaders.some(l=>l.id===m.responsableId&&match(this.fullName(l),f.lider))||(!m.responsableId&&match(this.rootName,f.lider)));}).sort((a,b)=>b.fecha.localeCompare(a.fecha)||b.created-a.created);}
 get meetingPages(){return Math.max(1,Math.ceil(this.filteredMeetings.length/15));}
 get pagedMeetings(){return this.filteredMeetings.slice((this.meetingPage-1)*15,this.meetingPage*15);}
 showMeeting(id:string){this.selectedMeetingFilter=id;this.personPage=1;this.search='';}

 async finishMeeting():Promise<void>{const p=this.profile(),active=this.activePersonMeeting;if(!p||!this.isOwner||!active||!this.ownsMeeting||active.estado!=='activa'||this.personBusy)return;this.personBusy=true;this.error='';try{await updateDoc(doc(db,'clientes',p.clienteId,'campanas',this.campaignId,'reuniones',active.id),{estado:'finalizada',finalizadaEn:serverTimestamp()});this.personFormOpen=false;this.message='Reunión finalizada.';}catch(e){this.error=e instanceof Error?e.message:'No se pudo finalizar la reunión.';}finally{this.personBusy=false;}}
 async savePerson():Promise<void>{
  const p=this.profile(),f=this.personForm,owner=this.activePersonMeeting?.responsableId??null;const registrarId=this.personOwner;
  if(!p||!this.campaignId||this.personBusy)return;
  if(!this.isOwner){this.error='No tienes permisos para registrar personas.';return;}
  if(!f.nombre.trim()||!f.apellido.trim()){this.error='Nombre y apellido son obligatorios.';return;}
  if(!f.fechaReunion||!f.lugarReunion.trim()){this.error='Indica fecha y lugar de la reunión.';return;}
  this.personBusy=true;this.error='';
  try{
   const base=collection(db,'clientes',p.clienteId,'campanas',this.campaignId,'reuniones').parent!;
   const meetings=collection(base,'reuniones');
   const active=this.activePersonMeeting;if(!active||active.estado!=='activa')throw Error('Crea o carga una reunión activa primero.');
   if(active&&(active.fecha!==f.fechaReunion||active.lugar!==f.lugarReunion.trim()))throw Error('Hay una reunión activa. Finalízala antes de iniciar otra con fecha o lugar diferentes.');
   const ancestors:string[]=[];const visited=new Set<string>();let cursor=owner;
   while(cursor){if(visited.has(cursor)||ancestors.length>30)throw Error('Jerarquía inconsistente.');visited.add(cursor);ancestors.push(cursor);const node=await getDoc(doc(base,'nodos',cursor));if(!node.exists()||node.data()['estado']==='inactivo')throw Error('El responsable no está disponible.');cursor=node.data()['padreId']||null;}
   const meetingDoc=doc(meetings,active.id);await runTransaction(db,async batch=>{const snapshot=await batch.get(meetingDoc);if(!snapshot.exists()||snapshot.data()['estado']!=='activa')throw Error('La reunión ya fue finalizada.');const data=snapshot.data();const aportes={...(data['aportes']||{[String(data['responsableId']||'root')]:Number(data['cantidad']||0)})};const key=owner||'root';aportes[key]=Number(aportes[key]||0)+1;
   batch.update(meetingDoc,{cantidad:increment(1),aportes});
   const people=owner?collection(base,'nodos',owner,'personas'):collection(base,'personasRaiz');
   batch.set(doc(people),{nombre:f.nombre.trim(),apellido:f.apellido.trim(),email:f.email.trim().toLowerCase(),telefono:f.telefono.trim(),identificacion:f.identificacion.trim(),departamento:f.departamento.trim(),ciudad:f.ciudad.trim(),etiquetaId:f.etiquetaId,observaciones:f.observaciones.trim(),multinodo:false,responsableId:owner,registradoPorLiderId:registrarId,reunionId:meetingDoc.id,fechaReunion:f.fechaReunion,lugarReunion:f.lugarReunion.trim(),creadoEn:serverTimestamp(),actualizadoEn:serverTimestamp()});
   for(const id of ancestors)batch.update(doc(base,'nodos',id),{votosRealesSubarbol:increment(1)});
   batch.set(doc(base,'metricas','red'),{registros:increment(1)},{merge:true});
   });this.personForm={...f,nombre:'',apellido:'',email:'',telefono:'',identificacion:'',observaciones:''};this.message='Persona registrada. Puedes agregar otra.';
   if(this.view==='comunidad'&&this.peopleOwner===owner)void this.loadPeopleFor(owner,false);
  }catch(e){this.error=e instanceof Error?e.message:'No fue posible registrar la persona.';}finally{this.personBusy=false;}
 }
 unavailable(action:string):void{this.message=action+' requiere portar las validaciones de la web antes de permitir cambios en Firebase.';}
 changeView(v:'grafica'|'tabla'|'comunidad'):void{if(v!=='grafica'&&!this.isOwner)return;if(v==='comunidad')this.showPeople();else{this.view=v;this.search='';}}
 next():void{this.page=Math.min(this.totalPages,this.page+1);}
 previous():void{this.page=Math.max(1,this.page-1);}
 navigate(path:string):void{this.menuOpen=false;void this.router.navigateByUrl(path);}
}
