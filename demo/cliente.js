// Reemplazo mínimo de supabase-js para la demo local. Cada pestaña guarda su propia sesión: se pueden abrir los cuatro roles a la vez.
(() => {
  window.DEMO = true; // lo impreso sale marcado como demostración
  const pedir = async (ruta, cuerpo) => {
    const r = await fetch(`/demo/${ruta}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ yo: sessionStorage.demo, ...cuerpo }) });
    return r.json();
  };
  window.supabase = { createClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: sessionStorage.demo ? {} : null } }),
      signInWithPassword: async ({ email, password }) => {
        const r = await pedir('entrar', { email, password });
        if (r.data) sessionStorage.demo = r.data;
        return r;
      },
      signOut: async () => { sessionStorage.removeItem('demo'); return {}; },
    },
    rpc: (nombre, args = {}) => pedir('rpc', { nombre, args }),
    storage: { from: () => ({ upload: async (nombre, datos) => {
      const r = await fetch(`/demo/subir/${nombre}?yo=${sessionStorage.demo}`, { method: 'POST', body: datos });
      return { error: r.ok ? null : new Error(await r.text()) };
    } }) },
    functions: { invoke: async (nombre, { body }) => pedir(nombre, body) },
    channel: () => {
      const canal = { on: (_, __, fn) => { canal.fn = fn; return canal; }, subscribe: (fn) => {
        canal.es = new EventSource('/demo/eventos');
        canal.es.onopen = () => fn('SUBSCRIBED');
        canal.es.onerror = () => fn('CHANNEL_ERROR');
        canal.es.onmessage = () => canal.fn();
        return canal;
      } };
      return canal;
    },
    removeChannel: (c) => c.es.close(),
  }) };
})();
