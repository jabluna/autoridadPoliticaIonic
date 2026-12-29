export type Etiqueta = {nombre:string;color:string};
export type EtiquetaGuardada = Etiqueta & {id:string;eliminada?:boolean};
export const ETIQUETAS_PREDETERMINADAS:ReadonlyArray<EtiquetaGuardada>=[
  {
    "id": "predeterminada-0",
    "nombre": "empresa",
    "color": "#2563eb"
  },
  {
    "id": "predeterminada-1",
    "nombre": "comerciante",
    "color": "#d97706"
  },
  {
    "id": "predeterminada-2",
    "nombre": "madre comunitaria",
    "color": "#db2777"
  },
  {
    "id": "predeterminada-3",
    "nombre": "comunal",
    "color": "#059669"
  },
  {
    "id": "predeterminada-4",
    "nombre": "transportador",
    "color": "#0891b2"
  },
  {
    "id": "predeterminada-5",
    "nombre": "constructor",
    "color": "#78716c"
  },
  {
    "id": "predeterminada-6",
    "nombre": "pensionado",
    "color": "#7c3aed"
  },
  {
    "id": "predeterminada-7",
    "nombre": "reservista",
    "color": "#475569"
  },
  {
    "id": "predeterminada-8",
    "nombre": "deportista",
    "color": "#16a34a"
  },
  {
    "id": "predeterminada-9",
    "nombre": "cultural",
    "color": "#e11d48"
  },
  {
    "id": "predeterminada-10",
    "nombre": "concejal",
    "color": "#4f46e5"
  },
  {
    "id": "predeterminada-11",
    "nombre": "alcalde",
    "color": "#dc2626"
  },
  {
    "id": "predeterminada-12",
    "nombre": "junta acción comunal",
    "color": "#0d9488"
  },
  {
    "id": "predeterminada-13",
    "nombre": "gobernador",
    "color": "#9333ea"
  },
  {
    "id": "predeterminada-14",
    "nombre": "diputado",
    "color": "#ea580c"
  },
  {
    "id": "predeterminada-15",
    "nombre": "presidente",
    "color": "#1d4ed8"
  }
];
/** Las etiquetas guardadas sustituyen los valores predeterminados, incluso si están eliminadas. */
export function combinarEtiquetas(guardadas:ReadonlyArray<EtiquetaGuardada>):Record<string,Etiqueta>{
 const ids=new Set(guardadas.map(e=>e.id));
 const merged=[...ETIQUETAS_PREDETERMINADAS.filter(e=>!ids.has(e.id)),...guardadas].filter(e=>!e.eliminada).sort((a,b)=>a.nombre.localeCompare(b.nombre,'es'));
 return Object.fromEntries(merged.map(e=>[e.id,{nombre:e.nombre,color:e.color}]));
}
