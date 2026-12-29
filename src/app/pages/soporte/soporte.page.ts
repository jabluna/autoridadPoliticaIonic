import {Component,OnInit,OnDestroy,inject} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {Router} from '@angular/router';
import {IonContent} from '@ionic/angular/standalone';
import {Capacitor} from '@capacitor/core';
import {Filesystem,Directory} from '@capacitor/filesystem';
import {Share} from '@capacitor/share';
import {auth} from '../../core/firebase';
type Ticket={id:string;asunto:string;categoria:string;estado:string;nuevoCliente:boolean};
type Message={id:string;autor:string;autorNombre:string;mensaje:string;creadoEn:string;adjunto?:{nombre:string}};
@Component({selector:'app-soporte',standalone:true,imports:[FormsModule,IonContent],templateUrl:'./soporte.page.html',styleUrls:['./soporte.page.scss']})
export class SoportePage implements OnInit,OnDestroy{
 private router=inject(Router);
 readonly categories=['Comercial','Soporte técnico','Facturación y pagos','Sugerencias y mejoras','Otras solicitudes'];
 readonly states:Record<string,string>={pendiente:'Pendiente',en_gestion:'En gestión',respondida:'Respondida',resuelta:'Resuelta'};
 rows:Ticket[]=[];messages:Message[]=[];selected:Ticket|null=null;creating=false;loading=true;busy=false;error='';loadError='';category=this.categories[0];subject='';body='';file:File|null=null;search='';filter='';owner=false;
 private timer:ReturnType<typeof setInterval>|undefined;private active='';private version=0;private polling=false;
 get filtered(){return this.rows.filter(r=>(!this.filter||this.filter===r.estado)&&(r.asunto+' '+r.categoria).toLowerCase().includes(this.search.toLowerCase()));}
 get unread(){return this.rows.filter(r=>r.nuevoCliente).length;}
 ngOnInit(){this.start();}
 ionViewWillEnter(){this.start();}
 ionViewDidLeave(){this.stop();}
 ngOnDestroy(){this.stop();}
 private start(){if(this.timer)return;void this.refresh();this.timer=setInterval(()=>void this.refresh(),12000);}
 private stop(){if(this.timer)clearInterval(this.timer);this.timer=undefined;}
 private async request(query='',form?:FormData,download=false){const user=auth.currentUser;if(!user)throw Error('Sesión requerida');const res=await fetch('https://autoridad-politica-web--autoridadpolitica.us-central1.hosted.app/api/soporte'+query,{method:form?'POST':'GET',headers:{Authorization:'Bearer '+await user.getIdToken()},body:form,cache:'no-store'});if(!res.ok){const e=await res.json().catch(()=>({}));throw Error(e.error||'Error de conexión');}return download?res.blob():res.json();}
 private form(action:string,id=''){const f=new FormData();f.set('action',action);if(id)f.set('id',id);return f;}
 private fail(e:unknown){this.error=e instanceof TypeError?'No se pudo conectar con el servidor de soporte. Intenta nuevamente.':e instanceof Error?e.message:'No fue posible completar la operación.';}
 async refresh(){if(this.polling)return;this.polling=true;try{const d=await this.request();this.rows=d.items;this.owner=d.owner;this.loadError='';if(this.active)await this.thread(this.active);}catch(e){this.loadError=e instanceof TypeError?'No se pudo conectar con el servidor de soporte. Verifica la conexión y que la versión Web esté publicada.':e instanceof Error?e.message:'No fue posible consultar las solicitudes.';}finally{this.loading=false;this.polling=false;}}
 private async thread(id:string){const v=++this.version,d=await this.request('?id='+encodeURIComponent(id));if(v===this.version&&this.active===id){this.selected=d.item;this.messages=d.messages;}}
 async open(id:string){this.active=id;this.creating=false;this.selected=null;this.body='';this.file=null;this.error='';try{await this.thread(id);await this.request('',this.form('leer',id));await this.refresh();}catch(e){this.fail(e);}}
 newTicket(){this.active='';++this.version;this.selected=null;this.creating=true;this.category=this.categories[0];this.subject='';this.body='';this.file=null;this.error='';}
 list(){this.active='';++this.version;this.selected=null;this.creating=false;this.body='';this.file=null;}
 choose(event:Event){const input=event.target as HTMLInputElement,f=input.files?.[0];input.value='';if(f&&f.size>10*1024*1024){this.error='Máximo 10 MB por archivo.';return;}this.file=f||null;}
 async send(){if(this.busy)return;this.busy=true;this.error='';try{const f=this.form(this.creating?'crear':'responder',this.selected?.id);f.set('categoria',this.category);f.set('asunto',this.subject);f.set('mensaje',this.body);if(this.file)f.set('file',this.file);const result=await this.request('',f);await this.open(result.id);}catch(e){this.fail(e);}finally{this.busy=false;}}
 async download(m:Message){if(!this.selected)return;try{const blob:Blob=await this.request('?id='+this.selected.id+'&archivo='+m.id,undefined,true);const name=(m.adjunto?.nombre||'archivo').replace(/[^a-zA-Z0-9._-]/g,'_');if(Capacitor.isNativePlatform()){const data=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onerror=reject;reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.readAsDataURL(blob);});const saved=await Filesystem.writeFile({path:Date.now()+'-'+name,data,directory:Directory.Cache});await Share.share({title:name,files:[saved.uri]});}else{const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}}catch(e){this.fail(e);}}
 date(s:string){return s?new Date(s).toLocaleString('es-CO'):'';}
 back(){void this.router.navigateByUrl('/dashboard');}
 legacy(){void this.router.navigateByUrl('/solicitudes-comerciales');}
}
