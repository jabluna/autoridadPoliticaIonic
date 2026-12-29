import { Browser as ElectoralBrowser } from '@capacitor/browser';
import { PushService } from '../../core/push.service';
import { CommercialService, type MasterNotice } from '../../core/commercial.service';
import { InterfaceSoundService } from '../../core/interface-sound.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Component, OnInit, inject } from '@angular/core';
import { GalleryComponent } from './gallery.component';
import { ReclutadosComponent } from './reclutados.component';
import { ElectoralChartComponent } from './electoral-chart.component';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import {
  collection, doc, getCountFromServer, getDoc, getDocs, updateDoc, query, where
} from 'firebase/firestore';
import { IonContent, IonIcon, IonSpinner, IonModal } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  checkmarkCircleOutline, gridOutline, layersOutline, logOutOutline,
  peopleOutline, shieldCheckmarkOutline, notificationsOutline, refreshOutline,
  searchOutline, trendingUpOutline, statsChartOutline, chevronBackOutline,
  chevronForwardOutline, closeOutline, locationOutline, menuOutline,
  personCircleOutline, pulseOutline, settingsOutline, mailOutline, folderOutline, imagesOutline, sunnyOutline, moonOutline, gitNetworkOutline
} from 'ionicons/icons';
import { AuthService } from '../../core/auth.service';
import { ThemeService } from '../../core/theme.service';
import { db, auth } from '../../core/firebase';

type CampaignSummary = {
  id: string; nombre: string; corporacion: string; estado: string; lema: string;
  metaVotos: number; partidoMovimiento: string; inicio:number; eleccion:number;
};
type NetworkMetrics = {
  integrantes: number; lideres: number; votosEstimados: number;
  votosRed: number; matrizDirectos: number; matrizProfundidad: number;
};
type LeaderSummary = {
  id: string; nombre: string; ciudad: string; fotoUrl: string;
  votos: number; estimado: number; matrizDirectos: number; matrizProfundidad: number; nivel?:number; multinodo?:boolean; puntuacion?:number; reuniones?:number; personasReuniones?:number;
};
type Notice = {
  id: string; titulo: string; mensaje: string; origen: string;
  leida: boolean; fecha: Date | null;
};
type SendLeader = {uid:string;nombre:string;ciudad:string;departamento:string;push?:{registrados:number;habilitados:number;ultimaSincronizacion:number|null}|null};
type AccountSummary = { nombre: string; plan: string; niveles: number; planActivo: boolean; logoURL: string; isFree: boolean; isPaid: boolean };
// The welcome prompt is shown at most once per account during an app runtime.
const shownFreeWelcome = new Set<string>();
type FirestoreDate = { toDate?: () => Date; seconds?: number };

const EMPTY_METRICS: NetworkMetrics = {
  integrantes: 0, lideres: 0, votosEstimados: 0, votosRed: 0,
  matrizDirectos: 0, matrizProfundidad: 0
};

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [ReclutadosComponent, GalleryComponent, ElectoralChartComponent, FormsModule, IonContent, IonIcon, IonSpinner, IonModal],
  templateUrl: './dashboard.page.html',
  styleUrls: ['./dashboard.page.scss']
})
export class DashboardPage implements OnInit {
  readonly profile = this.access.profile;
  readonly currentTheme = this.theme.theme;
  toggleTheme(): void { this.theme.toggle(); }
  loadingCampaigns = true;
  loggingOut = false;
  refreshing = false;
  warning = '';
  campaigns: CampaignSummary[] = [];
  campaignId = "";
  chartPoints:{t:number;v:number;meta:number}[]=[];
  chartPeriod='all';
  chartLeader='';
  chartDept=''; chartCity=''; chartFrom=''; chartTo=''; chartQuery=''; chartError=''; chartEnd=0;
  get chartDepartments(){return [...new Set(this.chartEntries.map(x=>x.dept))].sort();}
  get chartCities(){return [...new Set(this.chartEntries.filter(x=>!this.chartDept||x.dept===this.chartDept).map(x=>x.city))].sort();}
  get chartMatches(){const norm=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();const q=norm(this.chartQuery.trim());if(!q)return [];const ids=new Set(this.chartEntries.filter(e=>(!this.chartDept||e.dept===this.chartDept)&&(!this.chartCity||e.city===this.chartCity)).map(e=>e.id));return this.leaders.filter(x=>ids.has(x.id)&&q.split(/\s+/).every(t=>norm(x.nombre+' '+x.ciudad).includes(t))).slice(0,10);}
  clearChartFilters(){this.chartPeriod='all';this.chartDept='';this.chartCity='';this.chartFrom='';this.chartTo='';this.chartQuery='';this.chartLeader='';this.rebuildChart();}
  searchChartLeader(value:string){this.chartQuery=value;this.chartLeader='';const matches=this.chartMatches;if(matches.length===1)this.chartLeader=matches[0].id;this.rebuildChart();}
  handleBack():boolean{if(this.freeWelcomeOpen){this.closeFreeWelcome();return true;}if(this.menuOpen){this.menuOpen=false;return true;}if(this.campaignPickerOpen){this.campaignPickerOpen=false;return true;}if(this.notificationsOpen){this.notificationsOpen=false;return true;}if(this.activeTab==='lideres'&&this.selectedLeaderId){this.clearLeaderFilter();return true;}return false;}
  clearLeaderFilter(){this.leaderQuery='';this.selectedLeaderId='';}
  openPeopleMeetings():void { if(this.profile()?.rol==='cliente_admin') void this.router.navigate(['/mired'],{queryParams:{vista:'personas'}}); }
  openLeaderNetwork(item:LeaderSummary){void this.router.navigate(['/mired'],{queryParams:{nodo:item.id.split(':').slice(1).join(':')}});}
  changeTerritory(){this.chartCity='';this.chartLeader='';this.chartQuery='';this.rebuildChart();}
  chooseChartLeader(id:string){this.chartLeader=id;this.chartQuery=this.leaders.find(x=>x.id===id)?.nombre||'';this.rebuildChart();}
  viewLeader(item:LeaderSummary){this.selectLeader(item);this.leaderQuery=item.nombre;this.switchTab('lideres');}

  chartEntries:{id:string;t:number;v:number;meta:number;dept:string;city:string}[]=[];
  chartCuts:{t:number;v:number;meta:number}[]=[];
  dateValue(raw:any):number { return raw?.toMillis?.() ?? new Date(raw||'').getTime(); }
  rebuildChart():void {
    const camp=this.selectedCampaign;if(!camp){this.chartPoints=[];return;}
    const now=Date.now(), entries=this.chartEntries.filter(x=>(!this.chartLeader||x.id===this.chartLeader)&&(!this.chartDept||x.dept===this.chartDept)&&(!this.chartCity||x.city===this.chartCity)).sort((a,b)=>a.t-b.t);
    const cuts=this.chartLeader||this.chartDept||this.chartCity?[]:this.chartCuts;
    const first=Number.isFinite(camp.inicio)?Math.min(camp.inicio,now):entries.find(x=>Number.isFinite(x.t))?.t||now;
    this.chartError='';
    const custom=this.chartPeriod==='custom';
    const start=custom?Math.max(first,new Date(this.chartFrom+'T00:00:00').getTime()):this.chartPeriod==='all'?first:Math.max(first,now-Number(this.chartPeriod)*86400000);
    const end=custom?Math.min(now,new Date(this.chartTo+'T23:59:59').getTime()):now;
    this.chartEnd=this.chartPeriod==='all'?(camp.eleccion||now):end;
    if(!Number.isFinite(start)||!Number.isFinite(end)||start>end){this.chartError='Selecciona un rango de fechas válido.';this.chartPoints=[];return;}
    const days=new Map<number,{t:number;v:number;meta:number}>();let v=0,meta=0;
    days.set(first,{t:first,v:0,meta:0});for(const e of entries){if(!Number.isFinite(e.t)||e.t>now)continue;v+=e.v;meta+=e.meta;days.set(Math.max(first,e.t),{t:Math.max(first,e.t),v,meta});}
    if(cuts.length){const earliest=Math.min(...cuts.map(x=>x.t));for(const t of days.keys())if(t>=earliest)days.delete(t);for(const cut of cuts)if(cut.t>=first&&cut.t<=now)days.set(cut.t,cut);}
    days.set(now,{t:now,v:entries.reduce((s,e)=>s+e.v,0),meta:entries.reduce((s,e)=>s+e.meta,0)});
    const all=[...days.values()].sort((a,b)=>a.t-b.t);const prior=all.filter(x=>x.t<start).pop();this.chartPoints=[...(prior?[{...prior,t:start}]:[]),...all.filter(x=>x.t>=start&&x.t<=end)];
  }
  get chartGoal():number{return this.selectedCampaign?.metaVotos||0;}
  get chartIndividualGoal():number{return this.chartLeader?this.leaders.find(x=>x.id===this.chartLeader)?.estimado||0:0;}

  get selectedCampaign(): CampaignSummary | undefined { return this.campaigns.find(c=>c.id===this.campaignId); }
  ionViewWillEnter(): void { const p=this.profile(); if(p&&!this.loadingCampaigns) void this.loadDashboard(); }
  changeCampaign(id:string):void { const p=this.profile(); if(!p||this.loadingCampaigns||!this.campaigns.some(c=>c.id===id))return; localStorage.setItem("ap:campana:"+p.clienteId,id); this.projectionPage=1;this.selectedLeaderId="";void this.loadDashboard(); }
  metrics: NetworkMetrics = { ...EMPTY_METRICS };
  leaders: LeaderSummary[] = [];
  notices: Notice[] = [];
  account: AccountSummary | null = null;
  freeWelcomeOpen = false;
  hideFreeWelcome = false;
  private freeWelcomeKey = '';
  private freeWelcomeGoToNetwork = false;

  private maybeShowFreeWelcome(): void {
    const profile=this.profile();
    if(!profile || !this.account?.isFree || !this.account.planActivo) return;
    const key='ap:free-welcome:v1:'+profile.uid+':'+profile.clienteId;
    if(shownFreeWelcome.has(key))return;
    try { if(localStorage.getItem(key)==='1')return; } catch { /* storage may be unavailable */ }
    shownFreeWelcome.add(key);
    this.freeWelcomeKey=key;
    this.hideFreeWelcome=false;
    this.freeWelcomeGoToNetwork=false;
    this.freeWelcomeOpen=true;
  }
  closeFreeWelcome(goToNetwork=false):void {
    this.freeWelcomeGoToNetwork=goToNetwork;
    this.freeWelcomeOpen=false;
  }
  onFreeWelcomeDismiss():void {
    this.freeWelcomeOpen=false;
    if(this.hideFreeWelcome&&this.freeWelcomeKey){try{localStorage.setItem(this.freeWelcomeKey,'1');}catch{/* no persistent storage */}}
    const go=this.freeWelcomeGoToNetwork;
    this.freeWelcomeGoToNetwork=false;
    if(go) this.navigateMenu('/mired');
  }
  leaderQuery = '';
  projectionQuery = '';
  selectedLeaderId = '';
  projectionPage = 1;
  projectionPageSize = 5;
  readonly pushInbox=inject(PushService);
  readonly commercial=inject(CommercialService);
  get totalUnread(){return this.pushInbox.unreadCount+this.commercial.unreadCount;}
  openMasterNotice(n:MasterNotice):void{this.commercial.markRead(n.id);if(n.requestId){void this.router.navigate(['/solicitudes-comerciales'],{queryParams:{solicitud:n.requestId}});return;}this.messageDetail={title:n.title,body:n.body,autorNombre:'Master',fecha:n.fecha};}
  msnTab:'received'|'create'='received';
  messageDetail:{title:string;body:string;image?:string;autorNombre?:string;fecha?:number;destinatarios?:number;estado?:string}|null=null;
  receivedLimit=10;sentLimit=10;selectedSentIds:string[]=[];sentDeleteBusy=false;
  toggleSent(id:string){this.selectedSentIds=this.selectedSentIds.includes(id)?this.selectedSentIds.filter(x=>x!==id):[...this.selectedSentIds,id];}
  selectAllSent(){this.selectedSentIds=this.sentHistory.filter(m=>m.estado!=='pendiente').map(m=>m.id);}
  async deleteSent(all=false,ids=this.selectedSentIds){if(!this.canComposeMessages||this.sentDeleteBusy||this.sendBusy||(!all&&!ids.length)||!confirm(all?'¿Eliminar todo el historial de enviados de esta campaña al que tienes acceso?':'¿Eliminar '+ids.length+' mensajes del historial?'))return;this.sentDeleteBusy=true;try{const p=this.profile(),token=await auth.currentUser?.getIdToken(),campaign=this.campaignId;if(!p||!token||!campaign)throw Error('Selecciona una campaña');const q=new URLSearchParams({clienteId:p.clienteId,campanaId:campaign});const res=await fetch(this.messagingUrl+'?'+q,{method:'DELETE',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({all,ids})});const data=await res.json();if(!res.ok||!data.ok)throw Error(data.error||'No se pudo eliminar');this.selectedSentIds=[];await this.loadSentMessages();}catch(e){alert(e instanceof Error?e.message:'No se pudo eliminar');}finally{this.sentDeleteBusy=false;}}

  openReceived(m:{id:string;title:string;body:string;image?:string;autorNombre?:string;fecha?:number}){this.messageDetail=m;this.pushInbox.markRead(m.id);}
  sendMode:'all'|'geo'|'leaders'='all';sendDepts:string[]=[];sendCityKeys:string[]=[];sendPicker:'dept'|'city'|null=null;sendPickerSearch='';
  get effectiveRecipients(){return this.sendMode==='all'? [...new Set(this.sendLeaders.map(l=>l.uid))]:this.sendMode==='geo'?[...new Set(this.geographicLeaders.map(l=>l.uid))]:this.sendSelected.filter(uid=>this.sendLeaders.some(l=>l.uid===uid));}
  get selectedPushSummary(){const ids=new Set(this.effectiveRecipients),rows=this.sendLeaders.filter(l=>ids.has(l.uid));return {enabled:rows.filter(l=>Number(l.push?.habilitados)>0).length,missing:rows.filter(l=>l.push?.registrados===0).length,disabled:rows.filter(l=>l.push&&l.push.registrados>0&&l.push.habilitados===0).length,unknown:rows.filter(l=>!l.push).length};}
  pushLabel(l:SendLeader):string{return !l.push?'Sin diagnóstico':l.push.habilitados>0?'Push verificado · '+l.push.habilitados+' disp.':l.push.registrados===0?'Sin dispositivo registrado':'Sin push habilitado / pendiente';}
  get geographicLeaders(){return this.sendLeaders.filter(l=>(!this.sendDepts.length||this.sendDepts.includes(l.departamento))&&(!this.sendCityKeys.length||this.sendCityKeys.includes(JSON.stringify([l.departamento,l.ciudad]))));}
  get cityOptions(){return [...new Set(this.sendLeaders.filter(l=>!this.sendDepts.length||this.sendDepts.includes(l.departamento)).map(l=>JSON.stringify([l.departamento,l.ciudad])))].sort().map(key=>({key,label:JSON.parse(key).reverse().join(' · ')}));}
  get pickerOptions(){const q=this.sendPickerSearch.trim().toLowerCase();return (this.sendPicker==='dept'?this.sendDepartments.map(key=>({key,label:key})):this.cityOptions).filter(x=>x.label.toLowerCase().includes(q));}
  toggleGeo(key:string){if(this.sendPicker==='dept'){this.sendDepts=this.sendDepts.includes(key)?this.sendDepts.filter(x=>x!==key):[...this.sendDepts,key];this.sendCityKeys=this.sendCityKeys.filter(x=>this.cityOptions.some(c=>c.key===x));}else{this.sendCityKeys=this.sendCityKeys.includes(key)?this.sendCityKeys.filter(x=>x!==key):[...this.sendCityKeys,key];}}
  clearGeo(){if(this.sendPicker==='dept')this.sendDepts=[];this.sendCityKeys=[];}
  resetAudience(){this.sendMode='all';this.sendDepts=[];this.sendCityKeys=[];this.sendSelected=[];this.sendSearch='';this.sendPicker=null;}
  setAudience(mode:'all'|'geo'|'leaders'){this.resetAudience();this.sendMode=mode;}
  sendCopySelf=true;sendResult='';excludedProfiles=0;sendTitle='';sendBody='';sendSearch='';sendCity='';sendDept='';sendBusy=false;sendError='';sendImage:Blob|null=null;sendPreview='';
  sendLeaders:SendLeader[]=[];sendSelected:string[]=[];
  sentHistory:{id:string;title:string;body:string;image:string;autorNombre:string;fecha:number;destinatarios:number;estado:string}[]=[];
  electoralBusy=false;
  electoralError='';
  async openElectoral(){
    if(this.electoralBusy)return;
    this.electoralBusy=true;this.electoralError='';
    try{
      const p=this.profile(),token=await auth.currentUser?.getIdToken();
      if(!p||!token||!this.campaignId)throw Error('Selecciona una campaña.');
      const res=await fetch('https://autoridad-politica-web--autoridadpolitica.us-central1.hosted.app/api/veeduria/acceso',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({clienteId:p.clienteId,campanaId:this.campaignId})});
      const data=await res.json();
      if(!res.ok)throw Error(data.error||'Acceso no autorizado.');
      const url=new URL(data.url);
      if(url.origin!=='https://app.autoridad-politica.com'||url.pathname!=='/login')throw Error('Destino inválido.');
      await ElectoralBrowser.open({url:url.href});
    }catch(e){this.electoralError=e instanceof Error?e.message:'No fue posible ingresar.';}finally{this.electoralBusy=false;}
  }
  private readonly messagingUrl='https://autoridad-politica-web--autoridadpolitica.us-central1.hosted.app/api/mensajeria';
  get sendDepartments(){return [...new Set(this.sendLeaders.map(l=>l.departamento).filter(Boolean))].sort();}
  get sendCities(){return [...new Set(this.sendLeaders.filter(l=>!this.sendDept||l.departamento===this.sendDept).map(l=>l.ciudad).filter(Boolean))].sort();}
  get matchingSendLeaders(){const q=this.sendSearch.toLowerCase().trim();return this.sendLeaders.filter(l=>(!this.sendDept||l.departamento===this.sendDept)&&(!this.sendCity||l.ciudad===this.sendCity)&&(l.nombre+' '+l.ciudad).toLowerCase().includes(q));}
  get filteredSendLeaders(){return this.sendSearch.trim().length>=2?this.matchingSendLeaders.slice(0,15):[];}
  toggleSend(uid:string){this.sendSelected=this.sendSelected.includes(uid)?this.sendSelected.filter(x=>x!==uid):[...this.sendSelected,uid];}
  selectSendResults(){this.sendSelected=[...new Set([...this.sendSelected,...this.matchingSendLeaders.map(l=>l.uid)])];}
  async openCreateMessages(){this.msnTab='create';if(!this.canComposeMessages)return;this.sendResult='';this.resetAudience();this.sendSelected=[];this.sendDept='';this.sendCity='';this.sendSearch='';await this.loadSentMessages();}
  private async messagingRequest(method:string,form?:FormData){if(!this.canComposeMessages)throw Error('La creación de mensajes no está disponible en tu plan.');const p=this.profile(),token=await auth.currentUser?.getIdToken();if(!p||!token||!this.campaignId)throw Error('Selecciona una campaña');const q=new URLSearchParams({clienteId:p.clienteId,campanaId:this.campaignId});if(form){form.set('clienteId',p.clienteId);form.set('campanaId',this.campaignId);}const res=await fetch(this.messagingUrl+'?'+q,{method,headers:{Authorization:'Bearer '+token},...(form?{body:form}:{})});const raw=await res.text();let data;try{data=JSON.parse(raw);}catch{throw Error('Servidor de mensajería: HTTP '+res.status+' (respuesta no válida)');}if(!res.ok)throw Error(data.error||'No se pudo conectar con mensajería');return data;}
  async loadSentMessages(){if(!this.canComposeMessages)return;this.sendBusy=true;this.sendError='';this.sendLeaders=[];this.excludedProfiles=0;const campaign=this.campaignId;try{const data=await this.messagingRequest('GET');if(!Array.isArray(data.eligible))throw Error('La API no devolvió el listado de líderes');if(campaign!==this.campaignId)return;this.sendLeaders=[...new Map<string,SendLeader>(data.eligible.map((l:SendLeader)=>[l.uid,l])).values()];this.excludedProfiles=Number(data.excludedProfiles)||0;this.sentHistory=data.history||[];this.sendSelected=this.sendSelected.filter(uid=>this.sendLeaders.some(l=>l.uid===uid));this.selectedSentIds=this.selectedSentIds.filter(id=>this.sentHistory.some(m=>m.id===id));}catch(e){this.sendError=e instanceof Error?e.message:'Error de conexión';}finally{this.sendBusy=false;}}
  async chooseSendImage(event:Event){const file=(event.target as HTMLInputElement).files?.[0];if(!file)return;this.sendError='';this.sendImage=null;this.sendPreview='';try{const bitmap=await createImageBitmap(file);const canvas=document.createElement('canvas');const scale=Math.min(1,1200/Math.max(bitmap.width,bitmap.height));canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));const ctx=canvas.getContext('2d')!;ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();for(let q=.85;q>=.15;q-=.1){const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',q));if(blob&&blob.size<=500*1024){this.sendImage=blob;this.sendPreview=canvas.toDataURL('image/jpeg',q);return;}}throw Error('No se pudo comprimir la imagen');}catch(e){this.sendError=e instanceof Error?e.message:'Imagen no compatible';}}
  async sendMessage(){if(this.sendBusy||!this.canComposeMessages||!this.sendTitle.trim()||!this.sendBody.trim()||!this.effectiveRecipients.length)return;const recipients=this.effectiveRecipients;if(!confirm('¿Enviar a '+recipients.length+' líderes'+' y una copia para ti?'))return;this.sendBusy=true;this.sendError='';try{const f=new FormData();f.set('title',this.sendTitle);f.set('body',this.sendBody);f.set('recipients',JSON.stringify(recipients));f.set('copySelf','true');if(this.sendImage)f.set('image',this.sendImage,'mensaje.jpg');const result=await this.messagingRequest('POST',f);this.sendResult=result.warning||'Mensaje registrado y solicitud push aceptada por OneSignal. Esto no confirma la entrega a cada dispositivo.';this.sendTitle='';this.sendBody='';this.sendImage=null;this.sendPreview='';this.resetAudience();this.sendSelected=[];this.sendDept='';this.sendCity='';this.sendSearch='';await this.loadSentMessages();}catch(e){this.sendError=e instanceof Error?e.message:'Error de envío';alert(this.sendError);}finally{this.sendBusy=false;}}

  selectedPushIds:string[]=[];
  pushDateLabel(n:number){return new Date(n).toLocaleString('es-CO');}
  togglePush(id:string){this.selectedPushIds=this.selectedPushIds.includes(id)?this.selectedPushIds.filter(x=>x!==id):[...this.selectedPushIds,id];}
  selectAllPush(){this.selectedPushIds=this.selectedPushIds.length===this.pushInbox.inbox().length?[]:this.pushInbox.inbox().map(x=>x.id);}
  deletePush(ids:string[]){if(ids.length&&confirm('¿Eliminar los mensajes seleccionados?')){this.pushInbox.remove(ids);this.selectedPushIds=[];}}
  notificationsOpen = false;
  menuOpen = false;
  campaignPickerOpen = false;
  pickCampaign(id:string):void { this.campaignPickerOpen=false; if(id!==this.campaignId)this.changeCampaign(id); }
  activeTab: 'resumen' | 'lideres' | 'avisos' | 'galeria' | 'escrutinio' | 'potencial' = 'resumen';

  constructor(private readonly access: AuthService, private readonly router: Router, readonly theme: ThemeService, private readonly route: ActivatedRoute, readonly interfaceSound: InterfaceSoundService) {
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe(params=>{const tab=params.get('tab');if(tab==='lideres'||tab==='galeria'||tab==='escrutinio'||tab==='potencial'||tab==='avisos')this.activeTab=tab;else this.activeTab='resumen';});
    addIcons({
      checkmarkCircleOutline, gridOutline, layersOutline, logOutOutline,
      peopleOutline, shieldCheckmarkOutline, notificationsOutline, refreshOutline,
      searchOutline, trendingUpOutline, statsChartOutline, chevronBackOutline,
      chevronForwardOutline, closeOutline, locationOutline, menuOutline,
      personCircleOutline, pulseOutline, settingsOutline, mailOutline, folderOutline, imagesOutline, sunnyOutline, moonOutline
    });
  }

  canManageMedia=false;
  canAuthorizeMessages=false;
  canSendMessages=false;
  // Only an active paid membership and the existing sender authorization permit composing.
  get canComposeMessages():boolean{return this.account?.isPaid===true&&this.account.planActivo&&this.canSendMessages;}
  ngOnInit(): void { void this.loadDashboard(); }

  get firstName(): string { return this.profile()?.nombre.split(' ')[0] || 'Usuario'; }
  get roleLabel(): string { return this.profile()?.rol === 'cliente_admin' ? 'Propietario / Administrador' : 'Líder de red'; }
  get activeCampaigns(): number { return this.campaigns.filter(item => item.estado === 'activa').length; }
  get currentSlogan(): string { return this.selectedCampaign?.lema || ''; }
  get completion(): number {
    return this.metrics.votosEstimados > 0 ? this.metrics.votosRed / this.metrics.votosEstimados * 100 : 0;
  }
  get completionBar(): number { return this.clamp(this.completion); }
  get difference(): number { return this.metrics.votosEstimados - this.metrics.votosRed; }
  get unread(): number { return this.notices.filter(item => !item.leida).length; }
  get selectedLeader(): LeaderSummary | undefined {
    return this.leaders.find(item => item.id === this.selectedLeaderId);
  }
  get filteredLeaders(): LeaderSummary[] {
    const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es');
    const query=normalize(this.leaderQuery.trim());
    if(query.length<2||this.selectedLeaderId)return [];
    const terms=query.split(/\s+/);
    const matches:LeaderSummary[]=[];
    for(const item of this.leaders){
      const value=normalize(`${item.nombre} ${item.ciudad}`);
      if(terms.every(term=>value.includes(term)))matches.push(item);
      if(matches.length===10)break;
    }
    return matches;
  }
  searchIndividualLeader(value:string):void {
    this.leaderQuery=value;
    this.selectedLeaderId='';
    const matches=this.filteredLeaders;
    if(matches.length===1)this.selectedLeaderId=matches[0].id;
  }
  get projectionLeaders(): LeaderSummary[] {
    const query = this.projectionQuery.trim().toLocaleLowerCase('es');
    return [...this.leaders].filter(item =>
      !query || `${item.nombre} ${item.ciudad}`.toLocaleLowerCase('es').includes(query)
    ).sort((a, b) => b.votos - a.votos);
  }
  get projectionPages(): number { return Math.max(1, Math.ceil(this.projectionLeaders.length / this.projectionPageSize)); }
  get visibleProjection(): LeaderSummary[] {
    return this.projectionLeaders.slice((this.projectionPage - 1) * this.projectionPageSize,
      this.projectionPage * this.projectionPageSize);
  }
  get projectionMax(): number {
    return Math.max(1, ...this.projectionLeaders.flatMap(item => [item.votos, item.estimado]));
  }

  format(value: number): string { return value.toLocaleString('es-CO'); }
  percent(value: number): string { return Number.isFinite(value) ? value.toFixed(1) + '%' : '0.0%'; }
  clamp(value: number): number { return Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0)); }
  bar(value: number, max: number): number { return this.clamp(max > 0 ? value / max * 100 : 0); }
  leaderProgress(item: LeaderSummary): number { return item.estimado > 0 ? item.votos / item.estimado * 100 : 0; }
  leaderComparisonMax(item: LeaderSummary): number { return Math.max(1, item.votos, item.estimado); }

  changePageSize(value: number | string): void {
    this.projectionPageSize = Math.max(1, Number(value) || 5);
    this.projectionPage = 1;
  }
  changeProjectionQuery(value: string): void { this.projectionQuery = value; this.projectionPage = 1; }
  previousPage(): void { this.projectionPage = Math.max(1, this.projectionPage - 1); }
  nextPage(): void { this.projectionPage = Math.min(this.projectionPages, this.projectionPage + 1); }
  selectLeader(item: LeaderSummary): void { this.selectedLeaderId = item.id; this.leaderQuery=item.nombre; }
  notificationDate(date: Date | null): string {
    return date ? date.toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }) : 'Fecha no disponible';
  }
  navigateMenu(path: string): void { this.menuOpen = false; void this.router.navigateByUrl(path); }
  switchTab(tab: 'resumen' | 'lideres' | 'avisos' | 'galeria' | 'escrutinio' | 'potencial'): void {
    this.activeTab = tab;
    void this.router.navigate([], {relativeTo:this.route,queryParams:{tab},queryParamsHandling:'merge',replaceUrl:true});
    this.menuOpen = false;
  }

  async refresh(): Promise<void> {
    if (this.loadingCampaigns) return;
    this.refreshing = true;
    try { await this.loadDashboard(); } finally { this.refreshing = false; }
  }

  private async loadMediaAuthorization():Promise<void>{
    const p=this.profile();this.canManageMedia=p?.rol==='cliente_admin';this.canAuthorizeMessages=this.canManageMedia;this.canSendMessages=this.canManageMedia;
    if(p?.rol!=='red_usuario'||!p.campanaId)return;
    try{
      const base=['clientes',p.clienteId,'campanas',p.campanaId] as const;
      const [delegate,sender]=await Promise.all([getDoc(doc(db,...base,'autorizadoresMensajeria',p.uid)).catch(()=>null),getDoc(doc(db,...base,'emisoresMensajeria',p.uid)).catch(()=>null)]);
      this.canAuthorizeMessages=delegate?.data()?.['activo']===true;this.canSendMessages=sender?.data()?.['activo']===true;
      const permission=await getDoc(doc(db,'clientes',p.clienteId,'campanas',p.campanaId,'autorizacionesMedios',p.uid));
      this.canManageMedia=permission.exists()&&permission.data()['activo']===true;
    }catch{this.canManageMedia=false;}
  }
  private async loadDashboard(): Promise<void> {
    void this.loadMediaAuthorization();
    const current = this.profile();
    if (!current) { this.loadingCampaigns = false; return; }
    this.loadingCampaigns = true;
    this.warning = '';
    try {
      const [client,campaignsSnapshot,linked] = await Promise.all([getDoc(doc(db, 'clientes', current.clienteId)),current.rol==='cliente_admin'?getDocs(collection(db,'clientes',current.clienteId,'campanas')):Promise.resolve(null),current.rol==='red_usuario'&&current.campanaId?getDoc(doc(db,'clientes',current.clienteId,'campanas',current.campanaId)):Promise.resolve(null)]);
      if (!client.exists()) throw new Error('No se encontró la cuenta del cliente.');
      const data = client.data();
      const plan=data['plan'] as {id?:string;nombre?:string;meses?:number|string|null}|undefined;
      const hasDuration=plan?.meses!==undefined&&plan.meses!==null&&String(plan.meses).trim()!=='';
      const isFree=!!plan&&(hasDuration?Number(plan.meses)===0:[plan.id,plan.nombre].some(value=>String(value||'').trim().toLowerCase()==='free'));
      this.account = {
        nombre: String(data['nombreCliente'] || current.clienteNombre),
        plan: String((data['plan'] as { nombre?: string } | undefined)?.nombre || 'Plan activo'),
        niveles: Number(data['nivelesRed'] || 1),
        planActivo: data['planActivo'] !== false,
        logoURL: String(data['logoURL'] || ''),
        isFree,
        isPaid: hasDuration&&Number(plan?.meses)>0
      };
      if(!this.canComposeMessages){this.sendPicker=null;}

      let campaigns: Array<Record<string, unknown>> = campaignsSnapshot?.docs.map(item => ({ id: item.id, ...item.data() })) || [];
      if (current.rol === 'red_usuario' && current.campanaId) {
        campaigns = linked?.exists() ? [{ id: linked.id, ...linked.data() }] : [];
      }
      this.campaigns = campaigns.map(raw => ({
        id: String(raw['id'] || ''),
        nombre: String(raw['nombreCampana'] || 'Campaña'),
        corporacion: String(raw['corporacion'] || 'silueta'),
        estado: String(raw['estado'] || 'inactiva'),
        lema: String(raw['lema'] || ''),
        metaVotos: Number(raw['metaVotos'] || 0),
        partidoMovimiento: String(raw['partidoMovimiento'] || ''), inicio:this.dateValue(raw['creadoEn']||raw['fechaCreacion']), eleccion:this.dateValue(raw['fechaEleccion'])
      }));

      const saved=localStorage.getItem("ap:campana:"+current.clienteId);
      this.campaignId=(this.campaigns.find(c=>c.id===saved)||this.campaigns.find(c=>c.estado==="activa")||this.campaigns[0])?.id||"";
      if(this.campaignId)localStorage.setItem("ap:campana:"+current.clienteId,this.campaignId);
      // Misma estructura de Firestore y reglas de cálculo que dashboard web.
      // En el rol de líder se acota el cálculo a su propio subárbol, sin mostrar
      // campañas ni notificaciones privadas de otros clientes.
      this.chartEntries=[];this.chartCuts=[];this.chartLeader='';this.chartDept='';this.chartCity='';this.chartQuery='';this.chartPoints=[];
      const summary: NetworkMetrics = { ...EMPTY_METRICS };
      const leaderList: LeaderSummary[] = [];
      let complete = true;
      for (const campaign of this.campaigns.filter(c=>c.id===this.campaignId)) {
        try {
          const base = ['clientes', current.clienteId, 'campanas', campaign.id] as const;
          if (current.rol === 'red_usuario' && current.nodoId) {
            const own = await getDoc(doc(db, ...base, 'nodos', current.nodoId));
            if (own.exists() && own.data()['estado'] !== 'inactivo') {
              const node = own.data();
              const votes = node['multinodo'] === false ? Math.max(1, Number(node['estimacionVotos']) || 1) : 1;
              const people = await getCountFromServer(collection(db, ...base, 'nodos', own.id, 'personas'));
              summary.lideres += 1;
              summary.integrantes += people.data().count;
              summary.votosEstimados += Number(node['estimacionVotos'] || 0);
              summary.votosRed += votes;
              summary.matrizDirectos += 0;
              summary.matrizProfundidad = Math.max(summary.matrizProfundidad, 1);
              this.chartEntries.push({id:campaign.id+':'+own.id,t:this.dateValue(node['creadoEn']||node['createdAt']),v:votes,meta:Number(node['estimacionVotos'])||0,dept:String(node['departamento']||'Sin departamento').trim().toUpperCase(),city:String(node['ciudad']||node['municipio']||'Sin municipio').trim().toUpperCase()});
              leaderList.push(this.toLeader(campaign.id, own.id, node, votes, 0, 0));
              try{const meetings=await getDocs(query(collection(db,...base,'reuniones'),where('responsableId','==',own.id)));const leader=leaderList[leaderList.length-1];leader.reuniones=meetings.size;leader.personasReuniones=meetings.docs.reduce((sum,d)=>sum+(Number(d.data()['cantidad'])||0),0);}catch{ /* unavailable, not zero */ }
            }
            continue;
          }

          const nodesSnap = await getDocs(collection(db, ...base, 'nodos'));
          const activeNodes = nodesSnap.docs.filter(item => item.data()['estado'] !== 'inactivo');
          const nodeMap = new Map(activeNodes.map(item => [item.id, item.data()]));
          const children = new Map<string, string[]>();
          for (const node of activeNodes) {
            const parent = String(node.data()['padreId'] || '');
            children.set(parent, [...(children.get(parent) || []), node.id]);
          }
          summary.matrizDirectos += (children.get('') || []).length;

          const depthCache = new Map<string, number>();
          const depthOf = (id: string, seen = new Set<string>()): number => {
            if (depthCache.has(id)) return depthCache.get(id)!;
            if (seen.has(id)) return 0;
            const next = new Set(seen);
            next.add(id);
            const depth = 1 + Math.max(0, ...(children.get(id) || []).map(child => depthOf(child, next)));
            depthCache.set(id, depth);
            return depth;
          };
          summary.matrizProfundidad = Math.max(summary.matrizProfundidad, 0,
            ...(children.get('') || []).map(id => depthOf(id)));

          const voteCache = new Map<string, number>();
          const calculateVotes = (id: string, seen = new Set<string>()): number => {
            if (voteCache.has(id)) return voteCache.get(id)!;
            if (seen.has(id)) return 0;
            const node = nodeMap.get(id);
            if (!node) return 0;
            const next = new Set(seen);
            next.add(id);
            const own = node['multinodo'] === false
              ? Math.max(1, Number(node['estimacionVotos']) || 1) : 1;
            const votes = own + (children.get(id) || []).reduce((sum, child) => sum + calculateVotes(child, next), 0);
            voteCache.set(id, votes);
            return votes;
          };

          for (const node of activeNodes) {
            const value = node.data();
            this.chartEntries.push({id:campaign.id+':'+node.id,t:this.dateValue(value['creadoEn']||value['createdAt']),v:value['multinodo']===false?Math.max(1,Number(value['estimacionVotos'])||1):1,meta:Number(value['estimacionVotos'])||0,dept:String(value['departamento']||'Sin departamento').trim().toUpperCase(),city:String(value['ciudad']||value['municipio']||'Sin municipio').trim().toUpperCase()});
            leaderList.push(this.toLeader(
              campaign.id, node.id, value, calculateVotes(node.id),
              (children.get(node.id) || []).length, Math.max(0, depthOf(node.id) - 1)
            ));
          }
          try{const meetings=await getDocs(collection(db,...base,'reuniones'));const totals=new Map<string,{reuniones:number;personasReuniones:number}>();for(const d of meetings.docs){const data=d.data();const key=String(data['responsableId']||'');const row=totals.get(key)||{reuniones:0,personasReuniones:0};row.reuniones++;row.personasReuniones+=Number(data['cantidad'])||0;totals.set(key,row);}for(const leader of leaderList){if(leader.id.startsWith(campaign.id+':'))Object.assign(leader,totals.get(leader.id.slice(campaign.id.length+1))||{reuniones:0,personasReuniones:0});}}catch{ /* unavailable, not zero */ }
          summary.lideres += activeNodes.length;
          const [rootCount, ...counts] = await Promise.all([getCountFromServer(collection(db, ...base, 'personasRaiz')), ...activeNodes.map(item => getCountFromServer(collection(db, ...base, 'nodos', item.id, 'personas')))]);
          summary.integrantes += rootCount.data().count;
          summary.integrantes += counts.reduce((sum, item) => sum + item.data().count, 0);
          summary.votosEstimados += activeNodes.reduce((sum, item) =>
            sum + Number(item.data()['estimacionVotos'] || 0), 0);
          summary.votosRed += activeNodes.reduce((sum, item) => {
            const value = item.data();
            return sum + (value['multinodo'] === false
              ? Math.max(1, Number(value['estimacionVotos']) || 1) : 1);
          }, 0);
        } catch (error) {
          complete = false;
          console.warn('No se pudo calcular la red de la campaña', campaign.id, error);
        }
      }
      if(current.rol==='cliente_admin'){try{const snapshots=await Promise.all(['historicoCampana','historicoProyeccionDiaria'].map(name=>getDocs(collection(db,'clientes',current.clienteId,name))));for(const snap of snapshots)for(const d of snap.docs){const data=d.data();const row=(data['porCampana']||[]).find((x:any)=>x.id===this.campaignId);const t=this.dateValue(data['fechaCorte']);if(row&&Number.isFinite(t))this.chartCuts.push({t,v:Number(row.aporteCalculado)||0,meta:Number(row.estimadoManual)||0});}}catch{ /* historical rules may deny direct reads; reconstruction remains available */ }}
      this.metrics = summary;
      this.leaders = leaderList.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
      this.rebuildChart();
      this.selectedLeaderId = this.leaders.some(item => item.id === this.selectedLeaderId)
        ? this.selectedLeaderId : '';

      if (current.rol === 'cliente_admin') {
        try {
          const notices = await getDocs(collection(db, 'clientes', current.clienteId, 'notificaciones'));
          this.notices = notices.docs.map(item => {
            const value = item.data();
            const raw = (value['fecha'] || value['createdAt'] || value['creadoEn']) as FirestoreDate | string | number | undefined;
            let date: Date | null = null;
            if (raw && typeof raw === 'object' && typeof raw.toDate === 'function') date = raw.toDate();
            else if (raw && typeof raw === 'object' && typeof raw.seconds === 'number') date = new Date(raw.seconds * 1000);
            else if (typeof raw === 'string' || typeof raw === 'number') date = new Date(raw);
            return {
              id: item.id,
              titulo: String(value['titulo'] || 'Notificación'),
              mensaje: String(value['mensaje'] || value['descripcion'] || ''),
              origen: ['master', 'red', 'sistema'].includes(String(value['origen']))
                ? String(value['origen']) : 'sistema',
              leida: value['leida'] === true,
              fecha: date && !Number.isNaN(date.getTime()) ? date : null
            };
          }).sort((a, b) => (b.fecha?.getTime() || 0) - (a.fecha?.getTime() || 0));
        } catch (error) {
          complete = false;
          console.warn('No fue posible cargar notificaciones', error);
          this.notices = [];
        }
      } else {
        this.notices = [];
      }
      if (!complete) this.warning = 'Algunos datos no pudieron cargarse. Verifica tus permisos o la conexión.';
      // Open only once the actual plan has been read from Firebase.
      this.maybeShowFreeWelcome();
    } catch (error) {
      console.error('Error al obtener dashboard', error);
      this.warning = 'No fue posible cargar el dashboard. Desliza o usa el botón actualizar para reintentar.';
    } finally {
      this.loadingCampaigns = false;
    }
  }

  private toLeader(
    campaignId: string, id: string, value: Record<string, unknown>,
    votes: number, direct: number, depth: number
  ): LeaderSummary {
    return { nivel:Number(value['nivel']||0),multinodo:value['multinodo']!==false,puntuacion:typeof value['puntuacion']==='number'?value['puntuacion']:undefined,
      id: `${campaignId}:${id}`,
      nombre: [value['nombre'], value['apellido']].filter(Boolean).join(' ') || 'Líder',
      ciudad: String(value['municipio'] || value['ciudad'] || 'Ciudad no registrada'),
      fotoUrl: String(value['fotoUrl'] || ''),
      votos: votes,
      estimado: Number(value['estimacionVotos'] || 0),
      matrizDirectos: direct,
      matrizProfundidad: depth
    };
  }

  async markAsRead(item: Notice): Promise<void> {
    const current = this.profile();
    if (!current || current.rol !== 'cliente_admin' || item.leida) return;
    try {
      await updateDoc(doc(db, 'clientes', current.clienteId, 'notificaciones', item.id), { leida: true });
      item.leida = true;
    } catch {
      this.warning = 'No fue posible actualizar el estado de la notificación.';
    }
  }

  async logout(): Promise<void> {
    if (this.loggingOut) return;
    this.loggingOut = true;
    try {
      const p=this.profile();
      if(p)shownFreeWelcome.delete('ap:free-welcome:v1:'+p.uid+':'+p.clienteId);
      await this.access.logout();
      await this.router.navigateByUrl('/login', { replaceUrl: true });
    } catch {
      this.warning = 'No fue posible cerrar la sesión. Intenta nuevamente.';
    } finally {
      this.loggingOut = false;
    }
  }
}
