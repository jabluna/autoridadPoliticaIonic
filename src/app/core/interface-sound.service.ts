import { Injectable, signal } from '@angular/core';

@Injectable({providedIn:'root'})
export class InterfaceSoundService {
 readonly enabled=signal(this.readPreference());
 private context?:AudioContext;
 private last=0;
 private readPreference(){try{return localStorage.getItem('ap:interface-sound')!=='off';}catch{return true;}}
 toggle(){this.enabled.update(v=>!v);try{localStorage.setItem('ap:interface-sound',this.enabled()?'on':'off');}catch{}if(this.enabled())void this.play(true);}
 handleClick(event:MouseEvent){
  if(!event.isTrusted||!this.enabled())return;
  const target=event.composedPath().find(x=>x instanceof Element&&x.matches('button,a[href],ion-button,ion-tab-button,[role="button"]')) as Element|undefined;
  if(!target||target.matches(':disabled,[disabled],[aria-disabled="true"],[data-silent]'))return;
  void this.play(!!target.closest('nav,.mobile-tabs'));
 }
 async notification(){try{const ctx=this.context??=new AudioContext();if(ctx.state==='suspended')await ctx.resume();if(ctx.state!=='running')return;[660,880,1040].forEach((hz,i)=>{const t=ctx.currentTime+i*.14,o=ctx.createOscillator(),g=ctx.createGain();o.frequency.value=hz;g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(.16,t+.025);g.gain.exponentialRampToValueAtTime(.0001,t+.22);o.connect(g);g.connect(ctx.destination);o.start(t);o.stop(t+.23);});}catch{}}
 private async play(navigation=false){
  if(!this.enabled()||performance.now()-this.last<75)return;
  this.last=performance.now();
  try{
   const Audio=window.AudioContext||(window as unknown as {webkitAudioContext?:typeof AudioContext}).webkitAudioContext;
   if(!Audio)return;
   const ctx=this.context??=new Audio();
   if(ctx.state==='suspended')await ctx.resume();
   if(ctx.state!=='running'||!this.enabled())return;
   const t=ctx.currentTime,d=navigation?.065:.045;
   const osc=ctx.createOscillator(),gain=ctx.createGain();
   osc.type='sine';osc.frequency.setValueAtTime(navigation?740:880,t);osc.frequency.exponentialRampToValueAtTime(navigation?1040:620,t+d);
   gain.gain.setValueAtTime(.0001,t);gain.gain.exponentialRampToValueAtTime(.035,t+.005);gain.gain.exponentialRampToValueAtTime(.0001,t+d);
   osc.connect(gain);gain.connect(ctx.destination);osc.onended=()=>{osc.disconnect();gain.disconnect();};osc.start(t);osc.stop(t+d+.005);
  }catch{/* Audio is optional; never interrupt navigation. */}
 }
}
