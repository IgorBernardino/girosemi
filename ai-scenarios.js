(function (root) {
  'use strict';

  const scenarios = {
    parcela: {
      label: 'Parcela alta',
      context: 'Proposta fictícia de um Nivus Highline 2024. Cotação simulada de 48 parcelas de R$ 1.640. Nenhuma outra condição foi aprovada.',
      message: 'Gostei do Nivus, mas R$ 1.640 por mês ficou acima do que eu posso pagar.',
    },
    troca: {
      label: 'Valor da troca',
      context: 'Proposta fictícia de um Nivus Highline 2024 com um Polo Track 2023 na troca. Crédito estimado para a troca de R$ 39.000, sujeito a avaliação presencial.',
      message: 'Achei pouco R$ 39.000 pelo meu Polo. Dá para rever?',
    },
    visita: {
      label: 'Disponibilidade e visita',
      context: 'Cliente interessado em um Nivus Highline 2024 no cenário fictício da Matriz. Disponibilidade e horários ainda precisam ser confirmados.',
      message: 'Ainda tem o Nivus? Posso passar na loja à tarde?',
    },
  };

  function canTestAi(profileId) {
    return ['teste1', 'teste2', 'teste3'].includes(profileId);
  }

  const demo = { scenarios, canTestAi };
  if (typeof module === 'object') module.exports = demo;
  else root.GiroAiDemo = demo;
})(globalThis);
