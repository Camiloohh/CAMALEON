// Only accept bounded, inline PNGs. Never resolve an agent-supplied URL or path.
export function agentPng(value:unknown) {
  if (typeof value!=='string' || value.length>700000 || !value.startsWith('iVBORw0KGgo')) throw Error('INVALID_PNG');
  const bytes = Uint8Array.from(atob(value),c=>c.charCodeAt(0));
  const header = new DataView(bytes.buffer);
  if (bytes.length<33 || header.getUint32(8)!==13 || header.getUint32(12)!==0x49484452) throw Error('INVALID_PNG');
  const w=header.getUint32(16), h=header.getUint32(20);
  if (!w || !h || w>4096 || h>4096 || w*h>4194304) throw Error('INVALID_SIZE');
  return new File([bytes],'Recurso.png',{type:'image/png'});
}
