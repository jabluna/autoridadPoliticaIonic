import {Component,Input,Output,EventEmitter} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {collection,doc,setDoc,serverTimestamp} from 'firebase/firestore';
import {db,auth} from './firebase';
@Component({selector:'app-crear-etiqueta',standalone:true,imports:[FormsModule],template:`
<button type="button" class="add" (click)="opened=!opened" [disabled]="busy">+ Crear nueva etiqueta</button>
@if(opened){<div class="editor"><label>Nombre <input [(ngModel)]="name" [ngModelOptions]="{standalone:true}" maxlength="100" placeholder="Nombre de la etiqueta"></label><label>Color <input type="color" [(ngModel)]="color" [ngModelOptions]="{standalone:true}"></label>@if(error){<small role="alert">{{error}}</small>}<div class="actions"><button type="button" [disabled]="busy" (click)="opened=false">Cancelar</button><button type="button" class="save" [disabled]="busy||!name.trim()" (click)="save()">{{busy?'Guardando…':'Crear etiqueta'}}</button></div></div>}
`,styles:[`:host{display:block;font-size:12px}.add{color:#16834b;font-weight:700;background:transparent;padding:8px 0}.editor{display:grid;gap:8px;border:1px solid var(--ion-color-step-200,#cbd5e1);border-radius:12px;padding:10px;margin-top:6px}.editor label{display:flex;align-items:center;gap:8px}.editor input:not([type=color]){flex:1;min-width:0;background:transparent;color:inherit;border:1px solid #94a3b8;border-radius:7px;padding:8px}.editor input[type=color]{width:44px;height:32px}.actions{display:flex;justify-content:flex-end;gap:6px}.actions button{border-radius:8px;border:1px solid #94a3b8;background:transparent;color:inherit;padding:8px}.actions .save{background:#014cff;color:#fff;border:0}.editor small{color:#dc2626}`]})
export class CrearEtiquetaComponent{
 @Input() clienteId='';@Input() labels:Record<string,{nombre:string;color:string}>={};
 @Output() created=new EventEmitter<{id:string;nombre:string;color:string}>();
 opened=false;busy=false;error='';name='';color='#0d9488';
 async save(){const nombre=this.name.trim(),clienteId=this.clienteId,color=this.color;if(this.busy||!clienteId||!auth.currentUser||!nombre)return;if(Object.values(this.labels).some(t=>t.nombre.trim().toLocaleLowerCase('es')===nombre.toLocaleLowerCase('es'))){this.error='Ya existe una etiqueta con ese nombre.';return;}this.busy=true;this.error='';try{const ref=doc(collection(db,'clientes',clienteId,'etiquetasNodo'));await setDoc(ref,{nombre,color,descripcion:'',creadoEn:serverTimestamp(),actualizadoEn:serverTimestamp()});if(this.clienteId===clienteId){this.created.emit({id:ref.id,nombre,color});this.name='';this.opened=false;}}catch(e){this.error=e instanceof Error?e.message:'No se pudo crear la etiqueta.';}finally{this.busy=false;}}
}
