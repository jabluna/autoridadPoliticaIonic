import {Component,Input,OnChanges,AfterViewInit,OnDestroy,ViewChild,ElementRef} from '@angular/core';
import * as echarts from 'echarts';
@Component({selector:'app-electoral-chart',standalone:true,template:`<div class="tools"><button (click)="reset()">Zoom</button><button (click)="exportPng()">PNG</button><button (click)="expanded=!expanded">{{expanded?'Cerrar':'Pantalla completa'}}</button></div><div [class.expanded]="expanded" class="chart-wrap"><button class="close" [hidden]="!expanded" (click)="expanded=false">Cerrar ×</button><div #host class="chart"></div></div>`,styles:[`.tools{display:flex;gap:8px;flex-wrap:wrap}.tools button,.close{padding:9px;border-radius:8px;background:#014cff;color:white}.chart{width:100%;height:340px;background:white;border-radius:12px}.expanded{position:fixed;inset:0;z-index:9999;background:white;padding:12px;display:flex;flex-direction:column}.expanded .chart{flex:1;min-height:0}.close{align-self:flex-end}`]})
export class ElectoralChartComponent implements OnChanges,AfterViewInit,OnDestroy{
 @Input() points:{t:number;v:number;meta:number}[]=[];
 @Input() goal=0;@Input() individualGoal=0;@Input() election=0;
 @ViewChild('host') host!:ElementRef<HTMLDivElement>;
 expanded=false;private chart?:echarts.ECharts;private observer?:ResizeObserver;
 ngAfterViewInit(){this.chart=echarts.init(this.host.nativeElement);this.observer=new ResizeObserver(()=>this.chart?.resize());this.observer.observe(this.host.nativeElement);this.render();}
 ngOnChanges(){this.render();}
 ngOnDestroy(){this.observer?.disconnect();this.chart?.dispose();}
 reset(){this.chart?.dispatchAction({type:'dataZoom',start:0,end:100});}
 exportPng(){const url=this.chart?.getDataURL({type:'png',pixelRatio:2,backgroundColor:'#fff'});if(url){const a=document.createElement('a');a.href=url;a.download='proyeccion-electoral.png';a.click();}}
 private render(){if(!this.chart)return;const p=this.points,first=p[0]?.t||Date.now(),last=Math.max(first+86400000,p[p.length-1]?.t||first,Number.isFinite(this.election)?this.election:0),target=this.individualGoal||this.goal||1;
 const colors=['#dc2626','#f97316','#eab308','#2563eb','#16a34a'];
 const series:echarts.SeriesOption[]=[{name:'Proyectados acumulados',type:'line',data:p.map(x=>[x.t,x.v]),symbolSize:6,lineStyle:{width:3},areaStyle:{opacity:.22}},{name:'Estimados por líderes',type:'line',data:p.map(x=>[x.t,x.meta]),symbol:'none',lineStyle:{type:'dashed',color:'#64748b'}}];
 if(this.goal>0)series.push({name:'Meta electoral',type:'line',data:[[first,this.goal],[last,this.goal]],symbol:'none',lineStyle:{type:'dashed',color:'#15803d'},markLine:{silent:true,symbol:'none',label:{formatter:'Meta: '+this.goal,position:'insideEndTop'},data:[{yAxis:this.goal}]}});
 if(this.individualGoal>0&&this.individualGoal!==this.goal)series.push({name:'Meta individual',type:'line',data:[[first,this.individualGoal],[last,this.individualGoal]],symbol:'none',lineStyle:{type:'dashed',color:'#7c3aed'}});
 if(Number.isFinite(this.election)&&this.election>=first)series.push({name:'Elección',type:'line',data:[],markLine:{silent:true,symbol:'none',label:{formatter:new Date(this.election).toLocaleDateString('es-CO'),position:'insideEndTop'},data:[{xAxis:this.election}]}});
 this.chart.setOption({legend:{top:4,textStyle:{fontSize:10}},grid:{left:48,right:14,top:75,bottom:40},tooltip:{trigger:'axis',confine:true},xAxis:{type:'time',min:first,max:last,axisLabel:{hideOverlap:true,fontSize:10}},yAxis:{type:'value',min:0,axisLabel:{fontSize:10}},dataZoom:[{type:'inside'}],visualMap:{show:false,type:'piecewise',seriesIndex:0,dimension:1,pieces:colors.map((color,i)=>({...i?{gt:target*i/5}:{},...i<4?{lte:target*(i+1)/5}:{},color}))},series},{notMerge:true});
 }
}
