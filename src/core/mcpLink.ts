import type { McpSession } from './mcpSession';

const fragment = typeof location !== 'undefined' && location.hostname === '127.0.0.1'
  ? /^#camaleon-mcp=([a-f0-9]{64})$/.exec(location.hash) : null;
export const mcpWindow = !!fragment;
if (fragment) history.replaceState(null,'',location.pathname);

export function connectMcp(session:McpSession) {
  if (!fragment) return;
  const controller = new AbortController();
  const close = () => {
    controller.abort();
    session.stop('disconnected');
  };
  const post = (name:string,body?:string) => fetch('/__mcp/'+name,{
    method:'POST',headers:{Authorization:'Bearer '+fragment[1]},signal:controller.signal,
    cache:'no-store',redirect:'error',credentials:'omit',body,
  });
  async function serve() {
    const response = await post('connect');
    if (!response.ok || !response.body) throw Error();
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    while (!controller.signal.aborted) {
      const {done,value} = await reader.read();
      if (done) break;
      buffer += value;
      const messages = buffer.split('\n');
      buffer = messages.pop()!;
      for (const line of messages) {
        const msg = JSON.parse(line);
        if (msg.cancel) session.stop('cancelled',msg.cancel);
        if (!msg.ticket) continue;
        const {ticket,command,args,client} = msg;
        // Keep receiving cancellation while a command is pending.
        void session.call(ticket,command,args,client).then(async data => {
          const sent = await post('result',JSON.stringify({ticket,data}));
          if (!sent.ok) close();
        }).catch(close);
      }
    }
    close();
  }
  window.addEventListener('pagehide',close,{once:true});
  void serve().catch(close);
  return () => { window.removeEventListener('pagehide',close); close(); };
}
