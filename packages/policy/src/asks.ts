/** O que se pede sobre o que está a ser feito. Sem dependências: a página também o usa, para responder na hora. */
const flat = (text: string) => (text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");

const IT = "(?:isso|isto|aquilo|tudo isso|ess[ea] (?:pesquisa|trabalho|analise|programa)|[ao]s? (?:pesquisas?|trabalhos?|analises?|programas?|investigac(?:ao|oes))|o que (?:eu )?(?:te )?pedi)";
const BEFORE = "(?:(?:ei|oi|ola|e|entao|ai|mas|astro) )*";
const AFTER = "(?: (?:agora|ai|entao|ja|astro|por favor))*";
const NEWS = new RegExp(`^${BEFORE}(?:(?:e )?como (?:e que )?(?:vai|vao|esta|estao|anda|andam|ficou) ${IT}|em que (?:pe|ponto) (?:esta|estao|vai) ${IT}|${IT} como (?:e que )?(?:vai|vao|esta|estao|anda|andam|ficou)|${IT} (?:ja )?(?:acabou|acabaram|terminou|terminaram|esta pronto|esta pronta)`
  + `|(?:voce )?ja (?:acabou|terminou|acabaste|terminaste)(?: ${IT})?|(?:ainda )?(?:falta|demora) muito|quanto (?:tempo )?(?:ainda )?falta|(?:o )?que (?:e que )?(?:voce )?(?:esta|ta|estas) (?:fazendo|a fazer)|ainda (?:esta|ta|estas) (?:nisso|ai|trabalhando))${AFTER}$`, "u");
const DROP = new RegExp(`^${BEFORE}(?:para|pare|parar|pode parar|cancela|cancele|cancelar|pode cancelar|interrompe|interrompa) (?:com )?${IT}${AFTER}$`, "u");

/** "Como vai isso?" */
export const asksProgress = (text: string): boolean => NEWS.test(flat(text));
/** "Para com isso", "cancela a pesquisa". "Para tudo" é a paragem de emergência, e não isto. */
export const asksToDrop = (text: string): boolean => DROP.test(flat(text));
