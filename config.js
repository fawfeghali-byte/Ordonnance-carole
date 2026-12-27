// Synchronisation entre appareils (facultatif) — voir README.md.
// Collez ici l'URL et la clé « anon » de votre projet Supabase.
// Ces deux valeurs ne sont pas secrètes : les données sont chiffrées dans le
// navigateur avant l'envoi, et chaque compte ne voit que ses propres lignes.
window.ORDONNANCE_CONFIG = {
  supabaseUrl: 'https://dhpztpeznbnzgryrsfgx.supabase.co',
  supabaseAnonKey: 'sb_publishable_tjnZWoCkDp1jbV7zi-0sSA_FF9cBsgx',
  // Seules les adresses de la table « invitations » peuvent créer un compte. false masque le lien « Créer mon accès ».
  allowNewAccount: true,
};
