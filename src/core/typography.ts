export type Liquid={length:number;amount:number;seed:number};
export type Patina={amount:number;seed:number};
export type PrintEffect={width:number;height:number;liquid?:Liquid;patina?:Patina};
export type Typography = {
  liquid?:Liquid;
  patina?:Patina;
  outline?:{color:string;size:number};
  shadow?:{color:string;x:number;y:number;blur:number};
  bevel?:{size:number;angle:number};
  texture?:{amount:number};
};
export const effectNames={liquid:'Cromo líquido',patina:'Desgaste',outline:'Contorno',shadow:'Sombra',bevel:'Bisel',texture:'Textura'};
export const sampleTypography:Typography={
  outline:{color:'#222233',size:3},shadow:{color:'#101021',x:8,y:10,blur:3},
  bevel:{size:4,angle:120},texture:{amount:28},
};
export const printDefaults={liquid:{length:440,amount:80,seed:31},patina:{amount:55,seed:17}};
const templates={...sampleTypography,...printDefaults};
export function validTypography(input:unknown):input is Typography {
  if(!input || typeof input!=='object' || Array.isArray(input) || !Object.keys(input).length) return false;
  const limits:Record<string,[number,number]>={seed:[1,9999],length:[1,2000],size:[1,40],x:[-200,200],y:[-200,200],blur:[0,100],angle:[-180,180],amount:[1,100]};
  return Object.entries(input).every(([key,value])=>{
    if(!Object.hasOwn(templates,key) || !value || typeof value!=='object' || Array.isArray(value)) return false;
    const fields=Object.keys(templates[key as keyof Typography]!);
    return fields.length===Object.keys(value).length && fields.every(field=>{
      const v=value[field];
      if(field==='color') return typeof v==='string' && /^#[a-f0-9]{6}$/i.test(v);
      const [lo,hi]=limits[field];
      return Number.isInteger(v) && v>=lo && v<=hi;
    });
  });
}
