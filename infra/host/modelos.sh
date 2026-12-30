# shellcheck shell=bash
# Modelos de IA: que contas estão ligadas e que configuração isso dá ao OpenClaw.

MODELO_DIA=anthropic/claude-haiku-5-5
MODELO_COMPLEXO=anthropic/claude-sonnet-5-6
MODELO_CHATGPT=openai/gpt-6-luna
MODELO_CLOUDFLARE=@cf/google/gemma-4-26b-a4b-it
CLOUDFLARE_API=https://api.cloudflare.com/client/v4/accounts

# modelos_config CONTA_CLOUDFLARE LIGADO... -> JSON. O dia a dia começa nas contas gratuitas e só
# acaba no Claude quando elas se esgotam. O plugin astro-models manda os pedidos difíceis para o Claude.
modelos_config() {
  local conta=$1
  shift
  jq -n --arg dia "$MODELO_DIA" --arg complexo "$MODELO_COMPLEXO" --arg chatgpt "$MODELO_CHATGPT" \
    --arg gemma "$MODELO_CLOUDFLARE" --arg url "$CLOUDFLARE_API/$conta/ai/v1" '
    def ligado($x): $ARGS.positional | index($x) != null;
    [ if ligado("chatgpt") then $chatgpt else empty end,
      if ligado("cloudflare") then "workers-ai/" + $gemma else empty end,
      if ligado("claude") then $dia else empty end ] as $ordem
    # Títulos e resumos automáticos gastariam os poucos pedidos gratuitos.
    | {agents: {defaults: {model: {primary: $ordem[0], fallbacks: $ordem[1:]}, models: {}, utilityModel: ""}},
       # A revisão da conversa escolhe ela a reserva: fora de uma conversa, o OpenClaw nem sempre o faz.
       plugins: {allow: [], entries: {"astro-memory": {llm: {allowModelOverride: true, allowedModels: $ordem}}}},
       # Só o modelo da Cloudflare recebe uma lista reduzida, por isso só ele precisa de a abrir.
       tools: {byProvider: {anthropic: {deny: ["astro_tools_open"]}, openai: {deny: ["astro_tools_open"]}}}}
    | if ligado("claude") then
        # O Claude Code responde com a conta do dono. As ferramentas continuam a ser só as do Gateway.
        {agentRuntime: {id: "claude-cli"}} as $cli
        | .agents.defaults.models += {"anthropic/*": $cli, ($dia): ($cli + {alias: "haiku"}), ($complexo): ($cli + {alias: "sonnet"})}
        | .plugins.allow += ["anthropic", "astro-models"]
        | .plugins.entries["astro-models"] = {enabled: true, config: {complex: $complexo, light: $dia}, hooks: {allowConversationAccess: true}}
        # Uma pesquisa por semana, que pede bom juízo: avaliar se uma novidade serve ao ASTRO.
        | .plugins.entries["astro-improvements"] = {config: {model: $complexo}, llm: {allowModelOverride: true, allowedModels: [$complexo]}}
        # Uma triagem do e-mail por dia. É texto de estranhos: um modelo pequeno resiste pior a instruções escondidas.
        | .plugins.entries["astro-google"] = {config: {model: $dia}, llm: {allowModelOverride: true, allowedModels: [$dia]}}
        | .plugins.entries.anthropic = {enabled: true, config: {managedNativeTools: {default: []}}}
      else . end
    | if ligado("chatgpt") then
        .agents.defaults.models[$chatgpt] = {alias: "chatgpt", agentRuntime: {id: "openclaw"}}
        | .plugins.allow += ["openai"]
      else . end
    | if ligado("cloudflare") then
        # Sem pensar antes de responder: numa conversa falada, cada segundo é silêncio.
        .agents.defaults.models["workers-ai/" + $gemma] = {alias: "gemma", params: {chat_template_kwargs: {enable_thinking: false}}}
        | .models = {mode: "merge", providers: {"workers-ai": {
            baseUrl: $url,
            api: "openai-completions",
            apiKey: {source: "env", provider: "default", id: "CLOUDFLARE_API_TOKEN"},
            # Manda os pedidos para a mesma máquina, para aproveitar a parte repetida se a Cloudflare a descontar.
            headers: {"x-session-affinity": "astro"},
            models: [{id: $gemma, name: "Gemma 4 26B", input: ["text", "image"], reasoning: false, contextWindow: 256000, maxTokens: 4096}]
          }}}
        # Um modelo pequeno resiste pior a instruções escondidas numa página. Só vê trechos de pesquisa, e nunca abre páginas,
        # mesmo quando substitui o Claude no agente de pesquisa (ver docs/adr/0028-autorizacao-reforcada.md).
        | .tools.byProvider["workers-ai"] = {deny: ["astro_web_read", "web_fetch", "browser"]}
        # O texto só coincide enquanto a pesquisa for a única: se mais alguma ferramenta abrir, o aviso volta a crítico.
        | .security.audit.suppressions = [{checkId: "models.small_params", detailIncludes: "tools allowed: web_search.",
            reason: "O modelo gratuito só lê trechos de pesquisa. Depois disso, enviar, marcar, apagar e mexer em tomadas pede a autorização do dono."}]
      else . end' --args "$@"
}

# Contas ligadas, uma por linha. Vazio quando se usa uma chave de API ou ainda não há nada.
modelos_ligados() { sed -n 's/^ASTRO_MODELOS=//p' "$CFG/modelo.env" 2>/dev/null | tr ',' '\n'; }

# Volta a escrever a configuração a partir das contas ligadas.
modelos_escrever() {
  local ligados
  mapfile -t ligados < <(modelos_ligados)
  modelos_config "$(sed -n 's/^CLOUDFLARE_ACCOUNT_ID=//p' "$CFG/modelo.env")" "${ligados[@]}" >"$CFG/openclaw/modelo.json5"
}
