const chain = () => new Proxy(function () {}, { get(t, k) { if (k === 'then') return (res) => res({ data: null, error: null }); return chain(); }, apply() { return chain(); } });
export function createClient() {
  return { auth: { getSession: async () => ({ data: { session: null }, error: null }), getUser: async () => ({ data: { user: null }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signOut: async () => ({}) },
    rpc: () => chain(), from: () => chain(), functions: { invoke: async () => ({ data: null, error: null }) }, channel: () => chain(), removeChannel() {} };
}
export default { createClient };
