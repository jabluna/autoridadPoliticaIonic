import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { IonContent, IonIcon, IonSpinner } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { arrowBackOutline, shieldCheckmarkOutline, peopleOutline, folderOutline, linkOutline, cloudUploadOutline, closeOutline, refreshOutline, trashOutline, createOutline, globeOutline, downloadOutline } from 'ionicons/icons';
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { AuthService } from '../../core/auth.service';
import { db, storage } from '../../core/firebase';
type MessagingKind='autorizar'|'enviar';
interface MessagingLeader {id:string;uid:string;nombre:string;ciudad:string}
interface Campaign { id:string; nombre:string; estado:string }
interface Leader { id:string; uid:string; nombre:string; email:string; nivel:number; autorizado:boolean }
interface MediaEntry { id:string; nombre:string; descripcion:string; url:string; tipo:string; bytes:number; storagePath:string; timestamp:number }
const platforms=['facebook','instagram','tiktok','youtube','x','whatsapp','threads','linkedin'];
const domains:Record<string,string[]>={facebook:['facebook.com','fb.com','fb.me'],instagram:['instagram.com'],tiktok:['tiktok.com'],youtube:['youtube.com','youtu.be'],x:['x.com','twitter.com'],whatsapp:['wa.me','whatsapp.com'],threads:['threads.net','threads.com'],linkedin:['linkedin.com']};
function validUrl(raw:string,hosts?:string[]):string {
 const url=new URL(raw.trim());
 if(url.protocol!=='https:'||url.username||url.password||!url.hostname||raw.length>2048)throw Error('Introduce un enlace HTTPS válido.');
 if(hosts&&!hosts.some(h=>url.hostname===h||url.hostname.endsWith('.'+h)))throw Error('El enlace no corresponde a la red social seleccionada.');
 return url.toString();
}
function reason(e:unknown){return e instanceof Error?e.message:'Error al consultar o guardar información.';}
@Component({
 selector:'app-autorizaciones-gestion',standalone:true,imports:[FormsModule,IonContent,IonIcon,IonSpinner],
 template:`
 <ion-content class="gestion-screen" [fullscreen]="true"><main class="gestion-shell">
 <header><button class="back" (click)="back()" aria-label="Volver"><ion-icon name="arrow-back-outline"></ion-icon></button><div><small>CENTRO DE MEDIOS</small><h1>Autorizaciones y gestión</h1></div><button class="back" (click)="reload()" aria-label="Actualizar" [disabled]="loading||busy"><ion-icon name="refresh-outline"></ion-icon></button></header>
 <div class="hero"><ion-icon name="shield-checkmark-outline"></ion-icon><div><h2>Control de publicaciones</h2><p>Permisos, archivos, enlaces y redes sociales de campaña</p></div></div>
 @if(error){<p class="notice failure" role="alert">{{error}}</p>}
 @if(message){<p class="notice success" role="status">{{message}}</p>}
 @if(loading){<div class="loading"><ion-spinner></ion-spinner> Cargando campañas...</div>}
 @else if(!campaigns.length){<section class="panel">No hay campañas disponibles.</section>}
 @else{
 <section class="panel"><label>Selecciona la campaña<select [(ngModel)]="campaignId" (ngModelChange)="loadCampaign()" [disabled]="busy">@for(c of campaigns;track c.id){<option [value]="c.id">{{c.nombre}}</option>}</select></label></section>
 @if(loadingScope){<div class="loading"><ion-spinner></ion-spinner> Cargando información...</div>}
 @else{
 @if(isOwner||canAuthorizeMessages){
 <section class="panel"><h2>Autorizaciones de mensajería</h2><p>Permisos independientes por campaña.</p>
 @for(kind of messagingKinds;track kind){@if(kind==='enviar'||isOwner){
 <div class="messaging-permission"><div class="heading"><div><h3>{{kind==='autorizar'?'Quiénes pueden autorizar envíos':'Quiénes pueden enviar mensajes'}}</h3><p>{{messageGrants[kind].length}} líderes autorizados</p></div><button class="primary" [disabled]="busy" (click)="editMessaging(kind)">Editar permisos</button></div>
 <input [(ngModel)]="grantSearch[kind]" placeholder="Buscar autorizados por nombre o ciudad"><div class="bulk-tools"><button (click)="selectGrants(kind,true)">✓ Todos ({{matchingGrants(kind).length}})</button><button (click)="selectGrants(kind,false)">Ninguno</button><button class="bulk-remove" [disabled]="busy||!grantSelected[kind].length" (click)="revokeSelected(kind)"><ion-icon name="trash-outline"></ion-icon> Quitar ({{grantSelected[kind].length}})</button></div>
 @for(l of matchingGrants(kind).slice(0,grantLimit[kind]);track l.uid){<div class="leader-row grant-row"><input type="checkbox" aria-label="Seleccionar autorizado" [checked]="grantSelected[kind].includes(l.uid)" (change)="toggleGrant(kind,l.uid)"><div><strong>{{l.nombre}}</strong><small>{{l.ciudad}}</small></div><div class="actions"><button (click)="editMessaging(kind)" aria-label="Editar"><ion-icon name="create-outline"></ion-icon></button><button [disabled]="busy" (click)="revokeMessaging(kind,l)" aria-label="Revocar"><ion-icon name="trash-outline"></ion-icon></button></div></div>}@empty{<p>No hay autorizados que coincidan.</p>}@if(matchingGrants(kind).length>grantLimit[kind]){<button (click)="grantLimit[kind]=grantLimit[kind]+15">Ver más</button>}
 </div>}}
 </section>}
 @if(canManage){
 <section class="panel"><div class="heading"><div><h2><ion-icon name="people-outline"></ion-icon> Autorizaciones de publicación</h2><p>Controla qué líderes pueden publicar.</p></div>@if(isOwner){<button class="primary" (click)="permissionsOpen=true">Gestionar permisos</button>}</div>
 <div class="stats"><div><span>Líderes</span><strong>{{leaders.length}}</strong></div><div><span>Autorizados</span><strong>{{authorizedCount}}</strong></div><div><span>Pendientes</span><strong>{{leaders.length-authorizedCount}}</strong></div></div>
 @if(!isOwner){<p>Estás autorizado para publicar. Solo el propietario puede modificar permisos.</p>}
 </section>
 <section class="panel"><h2><ion-icon name="cloud-upload-outline"></ion-icon> Subir material de campaña</h2><p>Archivos de cualquier formato, máximo 20 MB.</p><div class="fields"><label>Nombre del material<input [(ngModel)]="fileName" maxlength="150" placeholder="Ej. Presentación de campaña"></label><label>Archivo<input type="file" (change)="selectFile($event)" [disabled]="busy"></label></div><button class="primary" (click)="uploadFile()" [disabled]="busy||!fileName.trim()||!selectedFile">Subir archivo</button>
 <hr><h3><ion-icon name="link-outline"></ion-icon> Publicar enlace externo</h3><div class="fields"><label>Título<input [(ngModel)]="linkName" maxlength="150"></label><label>Dirección URL<input [(ngModel)]="linkUrl" type="url" placeholder="https://..."></label></div><label>Descripción<textarea [(ngModel)]="linkDescription" maxlength="500" rows="2"></textarea></label><button class="primary" (click)="publishLink()" [disabled]="busy||!linkName.trim()||!linkUrl.trim()">Publicar enlace</button></section>
 <section class="panel"><h2><ion-icon name="globe-outline"></ion-icon> Redes sociales</h2><p>Deja vacío el enlace de una red social para ocultarla.</p><div class="fields">@for(key of platforms;track key){<label>{{socialLabel(key)}}<input type="url" [ngModel]="socialDraft[key]||''" (ngModelChange)="socialDraft[key]=$event" placeholder="https://..." [disabled]="busy"></label>}</div><button class="primary" (click)="saveSocial()" [disabled]="busy">Guardar redes sociales</button></section>
 }@else{<section class="panel"><p>No tienes autorización para gestionar material de campaña.</p></section>}
 <section class="panel"><div class="heading"><h2><ion-icon name="folder-outline"></ion-icon> Material publicado ({{media.length}})</h2></div><input class="search" [(ngModel)]="mediaSearch" placeholder="Buscar material">
 @for(item of filteredMedia;track item.id){<div class="media-row"><ion-icon [name]="item.tipo==='enlace'?'link-outline':'folder-outline'"></ion-icon><div class="media-info"><strong>{{item.nombre}}</strong><small>{{item.tipo==='enlace'?'Enlace externo':fileSize(item.bytes)}} · {{dateLabel(item.timestamp)}}</small>@if(item.descripcion){<p>{{item.descripcion}}</p>}</div><div class="actions"><button (click)="openItem(item)" aria-label="Abrir"><ion-icon name="download-outline"></ion-icon></button>@if(canManage){<button (click)="editItem(item)" aria-label="Editar"><ion-icon name="create-outline"></ion-icon></button><button (click)="removeItem(item)" [disabled]="busy" aria-label="Eliminar"><ion-icon name="trash-outline"></ion-icon></button>}</div></div>}@empty{<p class="empty">No hay materiales.</p>}
 </section>
 }}
 </main>
 @if(permissionsOpen&&isOwner){<div class="overlay" (click)="permissionsOpen=false"><div class="dialog" role="dialog" aria-modal="true" aria-label="Gestionar permisos" (click)="$event.stopPropagation()"><div class="heading"><div><h2>Permisos de publicación</h2><p>Autoriza o revoca a tus líderes</p></div><button class="close" (click)="permissionsOpen=false"><ion-icon name="close-outline"></ion-icon></button></div><div class="fields"><input [(ngModel)]="leaderSearch" placeholder="Buscar nombre o correo"><select [(ngModel)]="leaderLevel"><option value="">Todos los niveles</option>@for(level of leaderLevels;track level){<option [value]="level">Nivel {{level}}</option>}</select></div><div class="leader-list">@for(l of filteredLeaders;track l.id){<div class="leader-row"><div><strong>{{l.nombre}}</strong><small>{{l.email}} · Nivel {{l.nivel}}</small></div><button [class.authorized]="l.autorizado" [disabled]="busy||!l.uid" (click)="toggleAuthorization(l)">{{l.autorizado?'✓ Autorizado':'Autorizar'}}</button></div>}@empty{<p class="empty">No hay líderes que coincidan.</p>}</div><button class="primary" (click)="permissionsOpen=false">Cerrar</button></div></div>}
 @if(messagingEdit;as kind){<div class="overlay" (click)="messagingEdit=null"><div class="dialog" role="dialog" aria-modal="true" (click)="$event.stopPropagation()"><div class="heading"><h2>{{kind==='autorizar'?'Autorizar envíos':'Permitir envío de mensajes'}}</h2><button class="close" (click)="messagingEdit=null"><ion-icon name="close-outline"></ion-icon></button></div><input [(ngModel)]="messagingSearch" placeholder="Buscar por nombre o ciudad"><p>{{messagingSelected.length}} seleccionados</p><div class="bulk-tools"><button (click)="selectMessaging(true)">✓ Todos ({{matchingMessaging.length}})</button><button (click)="selectMessaging(false)">Ninguno</button></div><div class="leader-list">@for(l of filteredMessaging;track l.uid){<div class="leader-row"><div><strong>{{l.nombre}}</strong><small>{{l.ciudad}}</small></div><button [class.authorized]="messagingSelected.includes(l.uid)" (click)="toggleMessaging(l.uid)">{{messagingSelected.includes(l.uid)?'✓ Seleccionado':'Seleccionar'}}</button></div>}@empty{<p>{{messagingSearch.trim().length<2?'Escribe al menos dos caracteres para buscar.':'No hay coincidencias.'}}</p>}</div><button class="primary" [disabled]="busy" (click)="saveMessaging(kind)">Guardar permisos</button></div></div>}
 @if(editing){<div class="overlay" (click)="editing=null"><div class="dialog edit-dialog" role="dialog" aria-modal="true" aria-label="Editar material" (click)="$event.stopPropagation()"><div class="heading"><h2>Editar material</h2><button class="close" (click)="editing=null"><ion-icon name="close-outline"></ion-icon></button></div><label>Nombre<input [(ngModel)]="editName"></label>@if(editing.tipo==='enlace'){<label>Enlace<input [(ngModel)]="editUrl" type="url"></label>}@else{<label>Reemplazar archivo (opcional, máximo 20 MB)<input type="file" (change)="selectEditFile($event)" [disabled]="busy"></label>}<div class="actions"><button (click)="editing=null">Cancelar</button><button class="primary" (click)="saveEdit()" [disabled]="busy||!editName.trim()">Guardar cambios</button></div></div></div>}
 </ion-content>`,
 styles:[`
 :host{color:var(--apg0);display:block}.gestion-screen{--background:var(--apg1)}.gestion-shell{padding:calc(15px + env(safe-area-inset-top)) 15px 100px;max-width:920px;margin:auto}.gestion-shell>header{display:flex;align-items:center;gap:12px;margin-bottom:15px}.gestion-shell>header div{flex:1}.gestion-shell>header small{color:var(--apg86);font-size:10px;letter-spacing:.13em;font-weight:800}.gestion-shell h1{font-size:20px;line-height:1.2;margin:2px 0}.back,.close{color:inherit;background:var(--apg90);border:1px solid var(--apg91);border-radius:11px;padding:10px;font-size:19px}.hero{display:flex;gap:15px;align-items:center;padding:20px;border-radius:17px;background:linear-gradient(115deg,#80551c,#e9b660);color:#fff}.hero>ion-icon{font-size:33px;flex-shrink:0}.hero h2{margin:0;font-size:19px}.hero p{font-size:12px;margin:6px 0 0}.panel{margin-top:14px;border:1px solid var(--apg91);background:var(--apg90);border-radius:16px;padding:16px}.panel h2{margin:0 0 7px;font-size:17px}.panel h3{font-size:15px}.panel h2 ion-icon,.panel h3 ion-icon{color:#e9b660;vertical-align:middle}.panel p,.heading p{font-size:12px;color:var(--apg86);line-height:1.5}.heading{display:flex;gap:12px;flex-wrap:wrap;justify-content:space-between;align-items:center}.fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:13px;margin:14px 0}.panel label,.dialog label{font-size:12px;font-weight:700;display:block}.panel input,.panel select,.panel textarea,.dialog input,.dialog select{display:block;box-sizing:border-box;width:100%;min-width:0;margin:7px 0 12px;background:var(--apg1);color:inherit;border:1px solid var(--apg91);border-radius:11px;padding:11px;font-size:13px}.panel input[type=file]{font-size:11px}.primary{padding:11px 15px;border:0;border-radius:11px;background:#e9b660;color:#30200c;font-size:12px;font-weight:800}.primary:disabled,button:disabled{opacity:.5}.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:9px;margin-top:12px}.stats div{background:var(--apg1);border-radius:12px;padding:11px}.stats span{display:block;color:var(--apg86);font-size:10px}.stats strong{font-size:24px}.panel hr{border:0;border-top:1px solid var(--apg91);margin:20px 0}.media-row{display:flex;align-items:flex-start;gap:10px;padding:13px 5px;border-bottom:1px solid var(--apg91)}.media-row>ion-icon{color:#e9b660;font-size:20px}.media-info{min-width:0;flex:1;overflow-wrap:anywhere}.media-info strong,.leader-row strong{font-size:13px;display:block}.media-info small,.leader-row small{color:var(--apg86);font-size:11px;display:block;margin-top:4px}.actions{display:flex;gap:5px}.actions button:not(.primary){color:#e9b660;background:transparent;border:0;font-size:17px;padding:6px}.notice{padding:12px;border-radius:10px;font-size:12px}.failure{background:#b72c2c33;color:#ffaaaa}.success{background:#16785433;color:#83edac}.loading,.empty{padding:20px;text-align:center;font-size:12px;color:var(--apg86)}.overlay{position:fixed;inset:0;background:#0009;z-index:210;display:grid;place-items:center;padding:15px}.dialog{width:min(100%,630px);max-height:88vh;overflow-y:auto;background:var(--apg90);border:1px solid var(--apg91);color:var(--apg0);border-radius:18px;padding:17px}.leader-list{max-height:55vh;overflow-y:auto}.leader-row{display:flex;gap:12px;align-items:center;justify-content:space-between;background:var(--apg1);border-radius:12px;padding:13px;margin:8px 0}.leader-row>div{min-width:0;overflow-wrap:anywhere}.leader-row button{background:#e9b660;color:#30200c;border:0;border-radius:9px;padding:10px;font-size:11px;font-weight:800;white-space:nowrap}.leader-row button.authorized{background:#156e50}.edit-dialog>label{margin:12px 0}.edit-dialog .actions{justify-content:flex-end}
 .bulk-tools{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 10px}.bulk-tools button{display:inline-flex;align-items:center;justify-content:center;gap:4px;flex:1 1 auto;min-height:34px;padding:6px 8px;border:1px solid #b48b42;border-radius:8px;background:transparent;color:inherit;font-size:11px;font-weight:700}.bulk-tools .bulk-remove{background:#a93636;color:#fff;border-color:#a93636}.bulk-tools button:disabled{opacity:.4}.panel .grant-row{display:grid;grid-template-columns:20px minmax(0,1fr) auto;gap:9px;padding:9px;margin:5px 0}.panel .grant-row input[type=checkbox]{width:18px;height:18px;min-width:18px;margin:0;padding:0;accent-color:#b48b42}.grant-row .actions{gap:2px}.grant-row strong,.grant-row small{overflow-wrap:normal;word-break:normal}.grant-row .actions button{padding:5px}.messaging-permission>.heading{gap:8px;margin-bottom:8px}.messaging-permission>.heading p{margin:4px 0}.messaging-permission>.heading .primary{padding:8px 11px}.messaging-permission>input{margin:6px 0}.messaging-permission{border-top:1px solid var(--apg91);padding:12px 0}.messaging-permission h3{margin:0}.messaging-permission .leader-row .actions button{background:transparent;color:#e9b660;padding:6px}
 :host-context(.app-light) .hero{background:linear-gradient(120deg,#fff1c7,#e9b660);color:#754600}:host-context(.app-light) :is(.file,.media-row>ion-icon,.panel h2 ion-icon,.panel h3 ion-icon,.actions button:not(.primary)){color:#875715}`]
})
export class AutorizacionesGestionPage implements OnInit {
 readonly messagingKinds:MessagingKind[]=['autorizar','enviar'];
 canAuthorizeMessages=false;
 messagingLeaders:MessagingLeader[]=[];
 messageGrants:Record<MessagingKind,MessagingLeader[]>={autorizar:[],enviar:[]};
 messagingEdit:MessagingKind|null=null;messagingSearch='';messagingSelected:string[]=[];
 private messagingCollection(k:MessagingKind){return k==='autorizar'?'autorizadoresMensajeria':'emisoresMensajeria';}
 get matchingMessaging(){const q=this.messagingSearch.trim().toLocaleLowerCase('es');return this.messagingLeaders.filter(l=>(l.nombre+' '+l.ciudad).toLocaleLowerCase('es').includes(q));}
 get filteredMessaging(){return this.messagingSearch.trim().length<2?[]:this.matchingMessaging.slice(0,15);}
 selectMessaging(on:boolean){const ids=new Set(this.matchingMessaging.map(l=>l.uid));this.messagingSelected=on?[...new Set([...this.messagingSelected,...ids])]:this.messagingSelected.filter(x=>!ids.has(x));}
 grantSearch:Record<MessagingKind,string>={autorizar:'',enviar:''};grantSelected:Record<MessagingKind,string[]>={autorizar:[],enviar:[]};grantLimit:Record<MessagingKind,number>={autorizar:15,enviar:15};
 matchingGrants(k:MessagingKind){const q=this.grantSearch[k].trim().toLowerCase();return this.messageGrants[k].filter(l=>(l.nombre+' '+l.ciudad).toLowerCase().includes(q));}
 toggleGrant(k:MessagingKind,uid:string){this.grantSelected[k]=this.grantSelected[k].includes(uid)?this.grantSelected[k].filter(x=>x!==uid):[...this.grantSelected[k],uid];}
 selectGrants(k:MessagingKind,on:boolean){const ids=new Set(this.matchingGrants(k).map(l=>l.uid));this.grantSelected[k]=on?[...new Set([...this.grantSelected[k],...ids])]:this.grantSelected[k].filter(x=>!ids.has(x));}
 async revokeSelected(k:MessagingKind){const ids=new Set(this.grantSelected[k]);if(!ids.size||!confirm('¿Quitar permisos a '+ids.size+' líderes?'))return;this.messagingSelected=this.messageGrants[k].filter(l=>!ids.has(l.uid)).map(l=>l.uid);await this.saveMessaging(k);this.grantSelected[k]=[];}
 editMessaging(k:MessagingKind){if(!this.isOwner&&(k==='autorizar'||!this.canAuthorizeMessages))return;this.messagingEdit=k;this.messagingSearch='';this.messagingSelected=this.messageGrants[k].map(l=>l.uid);}
 toggleMessaging(uid:string){this.messagingSelected=this.messagingSelected.includes(uid)?this.messagingSelected.filter(x=>x!==uid):[...this.messagingSelected,uid];}
 async loadMessaging(){const p=this.profile();if(!p)return;this.canAuthorizeMessages=this.isOwner;if(!this.isOwner){const d=await getDoc(doc(db,...this.base,'autorizadoresMensajeria',p.uid));this.canAuthorizeMessages=d.data()?.['activo']===true;}if(!this.canAuthorizeMessages)return;const nodes=await getDocs(collection(db,...this.base,'nodos'));this.messagingLeaders=nodes.docs.filter(d=>d.data()['estado']!=='inactivo'&&d.data()['uid']&&d.data()['uid']!==p.uid&&Number(d.data()['nivel']||2)>1).map(d=>{const x=d.data();return {id:d.id,uid:String(x['uid']),nombre:[x['nombre'],x['apellido']].filter(Boolean).join(' '),ciudad:String(x['municipio']||x['ciudad']||'')};});for(const k of this.messagingKinds){if(k==='autorizar'&&!this.isOwner)continue;const docs=await getDocs(collection(db,...this.base,this.messagingCollection(k)));this.messageGrants[k]=docs.docs.filter(d=>d.data()['activo']===true).map(d=>{const x=d.data();return this.messagingLeaders.find(l=>l.uid===d.id)||{id:String(x['nodoId']||''),uid:d.id,nombre:String(x['nombre']||'Líder'),ciudad:String(x['ciudad']||'')};});}}
 async saveMessaging(k:MessagingKind){if(this.busy||(!this.isOwner&&(k==='autorizar'||!this.canAuthorizeMessages)))return;this.busy=true;this.error='';try{const p=this.profile();if(!p)return;const selected=new Set(this.messagingSelected);const batch=writeBatch(db);for(const l of this.messageGrants[k])if(!selected.has(l.uid))batch.delete(doc(db,...this.base,this.messagingCollection(k),l.uid));for(const l of this.messagingLeaders)if(selected.has(l.uid)&&!this.messageGrants[k].some(x=>x.uid===l.uid))batch.set(doc(db,...this.base,this.messagingCollection(k),l.uid),{activo:true,nodoId:l.id,nombre:l.nombre,ciudad:l.ciudad,actualizadoPor:p.uid,actualizadoEn:serverTimestamp()});await batch.commit();this.messagingEdit=null;await this.loadMessaging();this.message='Permisos de mensajería actualizados.';}catch(e){this.error=reason(e);}finally{this.busy=false;}}
 async revokeMessaging(k:MessagingKind,l:MessagingLeader){if(!confirm('¿Revocar permiso de '+l.nombre+'?'))return;this.messagingSelected=this.messageGrants[k].filter(x=>x.uid!==l.uid).map(x=>x.uid);await this.saveMessaging(k);}
 readonly profile=this.access.profile;readonly platforms=platforms;
 campaigns:Campaign[]=[];campaignId='';leaders:Leader[]=[];media:MediaEntry[]=[];socialDraft:Record<string,string>={};
 fileName='';selectedFile:File|null=null;linkName='';linkUrl='';linkDescription='';
 leaderSearch='';leaderLevel='';mediaSearch='';permissionsOpen=false;editing:MediaEntry|null=null;editName='';editUrl='';editFile:File|null=null;
 loading=true;loadingScope=false;busy=false;error='';message='';currentUserAuthorized=false;
 constructor(private readonly access:AuthService,private readonly router:Router){addIcons({arrowBackOutline,shieldCheckmarkOutline,peopleOutline,folderOutline,linkOutline,cloudUploadOutline,closeOutline,refreshOutline,trashOutline,createOutline,globeOutline,downloadOutline});}
 ngOnInit():void{void this.load();}
 get isOwner(){return this.profile()?.rol==='cliente_admin';}
 get canManage(){return this.isOwner||this.currentUserAuthorized;}
 get authorizedCount(){return this.leaders.filter(l=>l.autorizado).length;}
 get leaderLevels(){return [...new Set(this.leaders.map(x=>x.nivel))].sort((a,b)=>a-b);}
 get filteredLeaders(){const q=this.leaderSearch.trim().toLowerCase();return this.leaders.filter(l=>(!this.leaderLevel||String(l.nivel)===this.leaderLevel)&&(!q||(l.nombre+' '+l.email).toLowerCase().includes(q)));}
 get filteredMedia(){const q=this.mediaSearch.trim().toLowerCase();return this.media.filter(x=>x.nombre.toLowerCase().includes(q));}
 get base(){const p=this.profile();if(!p||!this.campaignId)throw Error('No hay campaña seleccionada.');return ['clientes',p.clienteId,'campanas',this.campaignId] as const;}
 socialLabel(k:string){const labels:Record<string,string>={facebook:'Facebook',instagram:'Instagram',tiktok:'TikTok',youtube:'YouTube',x:'X',whatsapp:'WhatsApp',threads:'Threads',linkedin:'LinkedIn'};return labels[k]||k;}
 dateLabel(t:number){return t?new Date(t).toLocaleDateString('es-CO'):'Sin fecha';}
 fileSize(b:number){return b>=1048576?(b/1048576).toFixed(1)+' MB':Math.max(1,Math.round(b/1024))+' KB';}
 back(){if(this.handleBack())return;void this.router.navigateByUrl('/dashboard');}
 handleBack():boolean{if(this.messagingEdit){this.messagingEdit=null;return true;}if(this.permissionsOpen){this.permissionsOpen=false;return true;}if(this.editing){this.editing=null;return true;}return false;}
 reload(){void this.load();}
 private async load():Promise<void>{
  this.loading=true;this.error='';this.message='';
  try{
   const p=this.profile();if(!p)throw Error('Inicia sesión.');
   const snap=p.rol==='cliente_admin'?await getDocs(collection(db,'clientes',p.clienteId,'campanas')):null;
   this.campaigns=snap?snap.docs.map(d=>({id:d.id,nombre:String(d.data()['nombreCampana']||'Campaña'),estado:String(d.data()['estado']||'')})):(p.campanaId?[{id:p.campanaId,nombre:'Mi campaña',estado:'activa'}]:[]);
   const saved=localStorage.getItem('ap:campana:'+p.clienteId);
   this.campaignId=this.campaigns.find(c=>c.id===saved)?.id||this.campaigns.find(c=>c.estado==='activa')?.id||this.campaigns[0]?.id||'';
   if(this.campaignId)await this.loadCampaign();
  }catch(e){this.error=reason(e);}finally{this.loading=false;}
 }
 async loadCampaign():Promise<void>{
  if(!this.campaignId)return;
  this.loadingScope=true;this.error='';this.media=[];this.leaders=[];this.socialDraft={};this.currentUserAuthorized=false;this.canAuthorizeMessages=false;this.messageGrants={autorizar:[],enviar:[]};this.messagingLeaders=[];this.messagingEdit=null;
  try{
   const p=this.profile();if(!p)throw Error('Sin sesión.');
   if(p.rol==='red_usuario'){
    if(p.campanaId!==this.campaignId)throw Error('Campaña no autorizada.');
    const permission=await getDoc(doc(db,...this.base,'autorizacionesMedios',p.uid));
    this.currentUserAuthorized=permission.exists()&&permission.data()['activo']===true;
   }
   await this.loadMessaging().catch(e=>{this.error='Mensajería: '+reason(e);});
   const [social,files]=await Promise.all([getDoc(doc(db,...this.base,'configuracionMedios','redesSociales')),getDocs(collection(db,...this.base,'archivosMedios'))]);
   this.socialDraft={...(social.data()?.['links']||{})};
   this.media=files.docs.map(d=>{const x=d.data();return {id:d.id,nombre:String(x['nombre']||'Material'),descripcion:String(x['descripcion']||''),url:String(x['url']||''),tipo:String(x['tipo']||''),bytes:Number(x['bytes']||0),storagePath:String(x['storagePath']||''),timestamp:x['creadoEn']?.toMillis?.()||0};}).sort((a,b)=>b.timestamp-a.timestamp);
   if(this.isOwner){
    const [nodes,auths]=await Promise.all([getDocs(collection(db,...this.base,'nodos')),getDocs(collection(db,...this.base,'autorizacionesMedios'))]);
    const active=new Set(auths.docs.filter(d=>d.data()['activo']===true).map(d=>d.id));
    this.leaders=nodes.docs.filter(d=>d.data()['estado']!=='inactivo').map(d=>{const x=d.data(),uid=String(x['uid']||'');return {id:d.id,uid,nombre:[x['nombre'],x['apellido']].filter(Boolean).join(' ')||'Sin nombre',email:String(x['email']||''),nivel:Number(x['nivel']||2),autorizado:active.has(uid)};}).sort((a,b)=>a.nivel-b.nivel||a.nombre.localeCompare(b.nombre,'es'));
   }
  }catch(e){this.error=reason(e);}finally{this.loadingScope=false;}
 }
 async toggleAuthorization(l:Leader):Promise<void>{
  if(!this.isOwner||this.busy||!l.uid)return;this.busy=true;this.error='';
  try{
   const node=await getDoc(doc(db,...this.base,'nodos',l.id));
   if(!node.exists()||node.data()['uid']!==l.uid||node.data()['estado']==='inactivo')throw Error('El líder no pertenece a la red activa.');
   const active=!l.autorizado;
   await setDoc(doc(db,...this.base,'autorizacionesMedios',l.uid),{activo:active,nodoId:l.id,nombre:l.nombre,email:l.email,actualizadoPor:this.profile()?.uid,actualizadoEn:serverTimestamp()});
   l.autorizado=active;this.message=active?'Publicación autorizada.':'Autorización revocada.';
  }catch(e){this.error=reason(e);}finally{this.busy=false;}
 }
 selectFile(event:Event){this.selectedFile=(event.target as HTMLInputElement).files?.[0]||null;}
 selectEditFile(event:Event){this.editFile=(event.target as HTMLInputElement).files?.[0]||null;}
 private async mutate(action:()=>Promise<void>,text:string){if(this.busy)return;this.busy=true;this.error='';this.message='';try{if(!this.canManage)throw Error('No tienes permiso para gestionar medios.');await action();await this.loadCampaign();this.message=text;}catch(e){this.error=reason(e);}finally{this.busy=false;}}
 uploadFile(){void this.mutate(async()=>{
  const file=this.selectedFile;if(!file||!this.fileName.trim())throw Error('Selecciona un archivo y escribe un título.');
  if(file.size<=0||file.size>20*1024*1024)throw Error('El archivo debe pesar máximo 20 MB.');
  const d=doc(collection(db,...this.base,'archivosMedios'));const ext=(file.name.split('.').pop()||'bin').replace(/[^a-z0-9]/gi,'').slice(0,12)||'bin';
  const path='medios/'+this.profile()?.clienteId+'/'+this.campaignId+'/archivosMedios/'+d.id+'.'+ext;
  const object=ref(storage,path);await uploadBytes(object,file,{contentType:file.type||'application/octet-stream'});
  try{await setDoc(d,{nombre:this.fileName.trim(),nombreOriginal:file.name.slice(0,250),tipo:file.type||'application/octet-stream',bytes:file.size,storagePath:path,creadoPor:this.profile()?.uid,creadoEn:serverTimestamp()});}catch(e){await deleteObject(object).catch(()=>undefined);throw e;}
  this.fileName='';this.selectedFile=null;
 },'Archivo publicado.');}
 publishLink(){void this.mutate(async()=>{const url=validUrl(this.linkUrl);await setDoc(doc(collection(db,...this.base,'archivosMedios')),{nombre:this.linkName.trim(),descripcion:this.linkDescription.trim().slice(0,500),tipo:'enlace',url,creadoPor:this.profile()?.uid,creadoEn:serverTimestamp()});this.linkName='';this.linkUrl='';this.linkDescription='';},'Enlace publicado.');}
 saveSocial(){void this.mutate(async()=>{const links:Record<string,string>={};for(const p of platforms){const value=(this.socialDraft[p]||'').trim();if(value)links[p]=validUrl(value,domains[p]);}await setDoc(doc(db,...this.base,'configuracionMedios','redesSociales'),{links,actualizadoPor:this.profile()?.uid,actualizadoEn:serverTimestamp()});},'Redes sociales actualizadas.');}
 editItem(m:MediaEntry){this.editing=m;this.editName=m.nombre;this.editUrl=m.url;this.editFile=null;}
 saveEdit(){void this.mutate(async()=>{const m=this.editing;if(!m||!this.editName.trim())throw Error('Escribe el nombre del material.');const changes:Record<string,string|number|ReturnType<typeof serverTimestamp>|undefined>={nombre:this.editName.trim(),actualizadoPor:this.profile()?.uid,actualizadoEn:serverTimestamp()};if(m.tipo==='enlace')changes['url']=validUrl(this.editUrl);if(m.tipo!=='enlace'&&this.editFile){const file=this.editFile;if(!file.size||file.size>20*1024*1024)throw Error('Archivo máximo de 20 MB.');const ext=(file.name.split('.').pop()||'bin').replace(/[^a-z0-9]/gi,'').slice(0,12)||'bin';const path='medios/'+this.profile()?.clienteId+'/'+this.campaignId+'/archivosMedios/'+m.id+'-'+Date.now()+'.'+ext;const uploaded=ref(storage,path);await uploadBytes(uploaded,file,{contentType:file.type||'application/octet-stream'});Object.assign(changes,{storagePath:path,nombreOriginal:file.name.slice(0,250),tipo:file.type||'application/octet-stream',bytes:file.size});try{await updateDoc(doc(db,...this.base,'archivosMedios',m.id),changes);}catch(e){await deleteObject(uploaded).catch(()=>undefined);throw e;}if(m.storagePath)await deleteObject(ref(storage,m.storagePath)).catch(()=>undefined);}else{await updateDoc(doc(db,...this.base,'archivosMedios',m.id),changes);}this.editing=null;this.editFile=null;},'Material actualizado.');}
 removeItem(m:MediaEntry){if(!window.confirm('¿Eliminar '+m.nombre+' definitivamente?'))return;void this.mutate(async()=>{if(m.storagePath)await deleteObject(ref(storage,m.storagePath));await deleteDoc(doc(db,...this.base,'archivosMedios',m.id));},'Material eliminado.');}
 async openItem(m:MediaEntry){try{const url=m.tipo==='enlace'?validUrl(m.url):await getDownloadURL(ref(storage,m.storagePath));window.open(url,'_blank','noopener,noreferrer');}catch(e){this.error=reason(e);}}
}
