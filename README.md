# Sessão

Diário pessoal de cinema em português. A interface original foi preservada e ampliada com contas Supabase, sincronização entre dispositivos e importação de coleções do TMDB.

## Instância publicada

- Site em [Sessão no GitHub Pages](https://felipefernandes7820-ai.github.io/sessao-cinema/).
- Código em [sessao-cinema](https://github.com/felipefernandes7820-ai/sessao-cinema).
- O projeto Supabase **sessão** recebeu a estrutura do banco, a função `tmdb`, os segredos e as URLs de autenticação.

Para começar, crie uma conta no site ou entre com uma conta existente do Supabase Auth desse projeto. Confirme o e-mail se solicitado. Em **Backup**, importe o JSON exportado da versão antiga. Depois confira **Conta → Sincronizar agora** e entre com a mesma conta no iPhone.

## Componentes

- GitHub Pages hospeda os arquivos estáticos gerados pelo Vite.
- Supabase Auth gerencia e-mail e senha.
- Postgres armazena filmes, capas, sessões e listas com RLS por usuário.
- A Edge Function `tmdb` guarda o token no servidor, valida a sessão e limita consultas por conta.
- IndexedDB mantém um cache por conta e permite editar sem conexão depois de entrar. A sincronização ocorre após alterações, ao voltar à página, ao reconectar e periodicamente enquanto a página está aberta.
- O controle de versões detecta alterações concorrentes. Em caso de conflito, abra **Conta** e selecione **Sincronizar agora**. O aplicativo guarda uma cópia de recuperação dos dois lados em **Backup** antes de aplicar a escolha.

## Desenvolvimento

Requer Node.js 22 ou superior.

```sh
npm ci
npm test
npm run build
npm run dev
```

O projeto inclui a URL e a chave publicável do Supabase identificado durante a configuração. São valores públicos destinados ao cliente. Para outro projeto, copie `.env.example` para `.env.local` e preencha os valores públicos. Para testar apenas a interface sem conta, defina `VITE_LOCAL_MODE=true` nesse arquivo. Esse modo funciona somente no servidor de desenvolvimento e não habilita o TMDB.

## Implantação

### Supabase

1. Entre na CLI com `npx supabase login`.
2. Vincule o projeto com `npx supabase link --project-ref abtikeyekyzlwmvaxoyd`.
3. Aplique a migração com `npx supabase db push`. Como alternativa, execute `supabase/migrations/202612280001_sessao.sql` no SQL Editor de um projeto novo. Confira antes se há migrações preexistentes no projeto.
4. Configure os segredos da Edge Function. `TMDB_TOKEN` deve conter o token de leitura da API do TMDB. `APP_ORIGIN` deve conter a origem HTTPS do site, por exemplo `https://SEU_USUARIO.github.io`. A origem não inclui o nome do repositório. Várias origens podem ser separadas por vírgula.
5. Publique com `npx supabase functions deploy tmdb --use-api`. O arquivo `config.toml` desativa a verificação de JWT no gateway para esta função, pois ela valida o usuário diretamente com Supabase Auth.
6. Em **Authentication → URL Configuration**, configure a URL do site, incluindo o caminho do repositório e a barra final. Use a mesma URL na lista de redirecionamentos permitidos. A confirmação por e-mail precisa estar configurada para o fluxo de cadastro.

Para configurar os segredos pela CLI sem colocar o token no histórico do terminal, use um arquivo privado contendo apenas `TMDB_TOKEN=...` e execute `npx supabase secrets set --env-file CAMINHO_DO_ARQUIVO_PRIVADO --project-ref abtikeyekyzlwmvaxoyd`. Configure a origem com `npx supabase secrets set APP_ORIGIN=https://SEU_USUARIO.github.io --project-ref abtikeyekyzlwmvaxoyd`.

Opcionalmente, após criar a conta pessoal no aplicativo, defina `TMDB_ALLOWED_USER_ID` com o UUID dessa conta em **Authentication → Users**. Isso restringe o proxy TMDB a ela. Revise também a política de cadastro do Supabase se outras pessoas não devam criar contas.

### GitHub Pages

1. Envie os arquivos deste projeto a um repositório GitHub. No plano gratuito, o repositório precisa ser público para usar Pages.
2. Em **Settings → Pages → Build and deployment**, selecione **GitHub Actions**.
3. Faça push na branch `main`. O workflow executa os testes, compila e publica `dist`.
4. Abra o endereço exibido pelo GitHub Pages e configure-o no Supabase conforme a etapa 6 acima.

Se usar outro projeto Supabase, também é possível definir `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` em **Settings → Secrets and variables → Actions → Variables**. Não inclua chaves secretas, `service_role` ou `TMDB_TOKEN` nas variáveis do frontend.

## Migrar a coleção antiga

1. No PC, abra o Sessão antigo pelo mesmo endereço local em que a coleção foi criada. Se necessário, inicie o servidor antigo com `node servidor.js` na pasta original e abra o endereço que ele mostrar.
2. Em **Backup**, exporte o JSON. Guarde uma cópia antes de qualquer alteração.
3. Entre no site novo e abra **Backup e migração**. Importe o JSON e escolha **Mesclar** se já houver dados. **Substituir** apaga os dados locais existentes antes da importação e sincroniza as exclusões.
4. Abra **Conta**, sincronize e confirme que a coleção aparece. No iPhone, abra a mesma URL e entre com a mesma conta.

O navegador não permite que o site do GitHub leia diretamente o IndexedDB de `localhost`. A exportação inclui filmes, sessões, listas e capas. Backups contêm seus dados pessoais. Guarde-os em local privado.

## Importar franquias

Em **Importar vários**, pesquise uma franquia no TMDB e escolha a coleção correspondente. Todos os filmes retornados ficam selecionados para revisão. Também é possível buscar títulos linha a linha e escolher se serão marcados como assistidos, adicionados à coleção ou à fila. O TMDB define os membros de cada coleção, então universos compartilhados e derivados podem exigir busca adicional. O limite por operação é de 500 filmes.

## Segurança e recuperação

- O token TMDB fica apenas nos segredos do Supabase. O proxy aceita somente rotas específicas e exige um usuário autenticado.
- A chave publicável não concede acesso irrestrito ao banco. RLS limita a leitura à própria conta e a função SQL controla gravações e versões.
- Exclusões são registradas na nuvem para que cheguem aos outros dispositivos. Um conflito impede a sincronização automática até ser resolvido.
- A cópia de recuperação guarda o último conflito neste dispositivo. Exporte-a antes de resolver outro conflito.
- Exporte backups periodicamente. O cache do navegador pode ser removido pelo sistema, especialmente no iPhone. O cache local não substitui o backup.
- O plano gratuito do Supabase tem limites de uso e pode pausar projetos inativos. Confira o painel se o site ficar sem conexão.

Este produto usa a API do TMDB, mas não é endossado ou certificado pelo TMDB.

## Referências

- [GitHub Pages com Actions](https://docs.github.com/en/get-started/start-your-journey/deploying-your-website-automatically)
- [Segredos de Edge Functions](https://supabase.com/docs/guides/functions/secrets)
- [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Coleções do TMDB](https://developer.themoviedb.org/reference/collection-details)
