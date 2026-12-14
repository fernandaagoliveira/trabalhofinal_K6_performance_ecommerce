// Gera credenciais únicas por VU/iteração pra evitar conflito de e-mail na API
export function criarUsuarioUnico(sufixo, modelo) {
  const prefixoEmail = modelo.email.split('@')[0];

  return {
    name: `Teste PGATS ${sufixo}`,
    email: `${prefixoEmail}_${sufixo}@pgats.local`,
    password: modelo.password,
  };
}
