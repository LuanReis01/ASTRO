/** Menos do que isto é a barra do navegador a encolher, e não o teclado. */
const KEYBOARD = 120;

/**
 * No iPhone, o teclado tapa a página em vez de a encolher, e o navegador empurra-a para cima: escondia a caixa de
 * escrever ou o princípio da conversa. Aqui a página fica do tamanho do que se vê.
 */
export function fitKeyboard(): void {
  const view = window.visualViewport;
  if (!view) return;
  const { classList, style } = document.documentElement;
  const fit = () => {
    // Com a página ampliada pelos dedos, também se vê menos.
    const open = view.scale < 1.05 && window.innerHeight - view.height > KEYBOARD;
    classList.toggle("typing", open);
    style.setProperty("--seen", open ? `${view.height}px` : "100%");
    style.setProperty("--above", open ? `${view.offsetTop}px` : "0px");
  };
  view.addEventListener("resize", () => {
    fit();
    if (classList.contains("typing")) document.activeElement?.scrollIntoView({ block: "nearest" });
  });
  view.addEventListener("scroll", fit);
}
