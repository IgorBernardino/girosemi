(function (root) {
  'use strict';

  const catalog = [
    { brand: 'Volkswagen', model: 'Polo', version: 'Track 1.0 MPI', year: 2023, transmission: 'Manual', type: 'Hatch', fipe: 67500, url: 'https://www.vw.com.br/' },
    { brand: 'Volkswagen', model: 'Nivus', version: 'Comfortline 200 TSI', year: 2023, transmission: 'Automático', type: 'SUV', fipe: 101800, url: 'https://www.vw.com.br/' },
    { brand: 'Volkswagen', model: 'T-Cross', version: 'Comfortline 200 TSI', year: 2022, transmission: 'Automático', type: 'SUV', fipe: 104500, url: 'https://www.vw.com.br/' },
    { brand: 'Volkswagen', model: 'Taos', version: 'Comfortline 250 TSI', year: 2022, transmission: 'Automático', type: 'SUV', fipe: 116900, url: 'https://www.vw.com.br/' },
    { brand: 'Fiat', model: 'Argo', version: 'Drive 1.0 Firefly', year: 2022, transmission: 'Manual', type: 'Hatch', fipe: 56600, url: 'https://www.fiat.com.br/' },
    { brand: 'Hyundai', model: 'HB20', version: 'Comfort 1.0', year: 2023, transmission: 'Manual', type: 'Hatch', fipe: 64000, url: 'https://www.hyundai.com.br/' },
    { brand: 'Chevrolet', model: 'Onix', version: 'LT 1.0', year: 2023, transmission: 'Manual', type: 'Hatch', fipe: 67400, url: 'https://www.chevrolet.com.br/' },
    { brand: 'Toyota', model: 'Corolla', version: 'XEi 2.0', year: 2022, transmission: 'Automático', type: 'Sedã', fipe: 118400, url: 'https://www.toyota.com.br/' },
  ];

  const defaultRules = { annualKm: 15000, extraKmRate: 0.12, listingPercent: 100, marginPercent: 12 };
  const terms = [12, 24, 36, 48, 60];
  const kinds = ['À vista', 'Financiamento', 'Troca + à vista', 'Troca + financiamento'];
  const labels = { open: 'Em negociação', won: 'Venda realizada', lost: 'Venda não realizada' };
  const clean = (value) => String(value ?? '').trim();
  const number = (value) => Math.max(0, Number(value) || 0);
  const round = (value) => Math.round(value * 100) / 100;
  const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  const brl = (value) => money.format(Number(value) || 0);
  const formatNumber = new Intl.NumberFormat('pt-BR');
  const norm = (value) => clean(value).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  function fullPlate(value) {
    const plate = clean(value).toUpperCase().replace(/[\s-]/g, '');
    if (!/^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(plate)) return '';
    return plate.replace(/^(....)(\d)/, (_, start, digit) => start + 'ABCDEFGHIJ'[Number(digit)]);
  }
  function plateSuffix(value) {
    const suffix = clean(value).toUpperCase().replace(/[\s-]/g, '');
    return /^\d[A-Z0-9]\d{2}$/.test(suffix) ? fullPlate('AAA' + suffix).slice(-4) : '';
  }
  const hasTrade = (kind) => clean(kind).startsWith('Troca');
  const hasFinance = (kind) => norm(kind).includes('financiamento');
  const vehicleName = ({ brand, model, version, year } = {}) => [brand, model, version, year].filter(Boolean).join(' ');
  const shortName = ({ brand, model } = {}) => [brand, model].filter(Boolean).join(' ');

  function dateKey(date = new Date()) {
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  }

  function dateOffset(days, sameMonth = false) {
    const date = new Date();
    date.setDate(sameMonth ? Math.max(1, date.getDate() + days) : date.getDate() + days);
    return dateKey(date);
  }

  function dateLabel(value) {
    return value ? value.slice(0, 10).split('-').reverse().join('/') : '—';
  }

  function emptyProposal() {
    return { id: '', customer: '', phone: '', vehicle: '', vehicleId: '', kind: 'À vista', price: '', cash: '', trade: '', payoff: '', payment: '', term: '', customerNote: '', note: '', nextDate: '', nextTime: '', nextAction: '', done: false, status: 'open' };
  }

  function seed() {
    const records = [
      { id: 'demo-1', customer: 'Mariana Costa', vehicle: 'Volkswagen Nivus Comfortline 2023', kind: 'Troca + financiamento', price: 93900, cash: 5000, trade: 41000, payoff: 6000, payment: 1720, term: 48, nextDate: dateOffset(0), nextTime: '14:30', nextAction: 'Confirmar a proposta com troca', status: 'open' },
      { id: 'demo-2', customer: 'Rafael Lima', vehicle: 'Volkswagen Polo Track 2023', kind: 'Financiamento', price: 67900, cash: 18000, payment: 1480, term: 48, nextDate: dateOffset(-1), nextTime: '10:00', nextAction: 'Retornar sobre a cotação do banco', status: 'open' },
      { id: 'demo-3', customer: 'Beatriz Rocha', vehicle: 'Volkswagen T-Cross Comfortline 2022', kind: 'Troca + à vista', price: 102900, trade: 52500, status: 'won', closedDate: dateOffset(-2, true), finalValue: 101900, finalKind: 'Troca + à vista', finalTrade: 52500, plate: 'ABC1D23' },
      { id: 'demo-4', customer: 'André Martins', vehicle: 'Fiat Argo Drive 2022', kind: 'À vista', price: 57900, status: 'lost', closedDate: dateOffset(-3, true), lossReason: 'Preço' },
      { id: 'demo-5', customer: 'Juliana Alves', vehicle: 'Toyota Corolla XEi 2022', kind: 'À vista', price: 119900, status: 'won', closedDate: dateOffset(-4, true), finalValue: 119900, finalKind: 'À vista' },
    ];
    return {
      proposals: records.map((record, index) => ({ ...emptyProposal(), created: dateOffset(-index, true), updated: dateOffset(-index, true), ...record })),
      stock: catalog.filter((vehicle) => ['Polo', 'Nivus', 'T-Cross', 'Taos', 'Argo', 'Corolla'].includes(vehicle.model)).map((vehicle, index) => ({ ...vehicle, id: 'stock-' + index, km: [34000, 38700, 48600, 51200, 55900, 43900][index], price: [67900, 93900, 102900, 115900, 57900, 119900][index] })),
      rules: { ...defaultRules },
      exceptions: [],
    };
  }

  function matchingRule(input, rules, exceptions) {
    const km = number(input.km);
    const matching = exceptions.filter((rule) => ['brand', 'model', 'version', 'year'].every((field) => !clean(rule[field]) || norm(rule[field]) === norm(input[field])) && km >= number(rule.minKm) && (clean(rule.maxKm) === '' || km <= number(rule.maxKm)));
    const exactFields = (rule) => ['brand', 'model', 'version', 'year', 'minKm', 'maxKm'].filter((field) => clean(rule[field])).length;
    const rule = matching.sort((first, second) => exactFields(second) - exactFields(first))[0];
    return { ...rules, ...rule, name: rule?.name ?? 'Regra geral de demonstração' };
  }

  function evaluate(input, rules, exceptions = []) {
    const rule = matchingRule(input, rules, exceptions);
    const fipe = number(input.fipe);
    const expenses = round(number(input.repair) + number(input.docs) + number(input.extra));
    const age = clean(input.year) ? Math.max(1, new Date().getFullYear() - number(input.year)) : 1;
    const exceededKm = Math.max(0, number(input.km) - age * number(rule.annualKm));
    const deduction = round(exceededKm * number(rule.extraKmRate));
    const listing = Math.max(0, round(fipe * number(rule.listingPercent) / 100 - deduction));
    const margin = round(listing * number(rule.marginPercent) / 100);
    const ceiling = Math.max(0, round(listing - expenses - margin));
    return { rule, expenses, deduction, listing, margin, ceiling, exceededKm };
  }

  function deal(proposal) {
    const trade = hasTrade(proposal.kind) ? round(number(proposal.trade) - number(proposal.payoff)) : 0;
    const cash = hasFinance(proposal.kind) ? number(proposal.cash) : 0;
    return { trade, cash, balance: Math.max(0, round(number(proposal.price) - trade - cash)) };
  }

  function monthly(proposals, month) {
    const closed = proposals.filter((item) => item.closedDate?.slice(0, 7) === month && item.status !== 'open');
    const won = closed.filter((item) => item.status === 'won');
    const lost = closed.filter((item) => item.status === 'lost');
    return { closed, won, lost, revenue: round(won.reduce((sum, item) => sum + number(item.finalValue ?? item.price), 0)), rate: closed.length ? Math.round(won.length / closed.length * 100) : 0 };
  }

  function proposalMessage(proposal) {
    const values = deal(proposal);
    const greeting = clean(proposal.customer).split(/\s+/)[0];
    const lines = [`Oi${greeting ? ', ' + greeting : ''}! Separei a condição${proposal.vehicle ? ' para o ' + proposal.vehicle : ''} que conversamos.`];
    if (number(proposal.price)) lines.push(`O valor negociado ficou em ${brl(proposal.price)}.`);
    if (hasTrade(proposal.kind) && number(proposal.trade)) {
      lines.push(`Seu carro na troca foi avaliado em ${brl(proposal.trade)}${number(proposal.payoff) ? `, com diferença líquida de ${brl(values.trade)} após a quitação` : ''}.`);
    }
    if (values.cash) lines.push(`A entrada em dinheiro é de ${brl(values.cash)}.`);
    if (hasFinance(proposal.kind) && number(proposal.payment) && terms.includes(Number(proposal.term))) {
      lines.push(`A cotação do banco ficou em ${proposal.term}x de ${brl(proposal.payment)}.`);
    } else if (hasFinance(proposal.kind)) {
      lines.push(`O saldo a financiar é de ${brl(values.balance)}.`);
    } else if (hasTrade(proposal.kind)) {
      lines.push(`Com a troca, a diferença a pagar fica em ${brl(values.balance)}.`);
    }
    lines.push('Essa condição faz sentido pra você? Se preferir, podemos marcar um horário pra ver o carro de perto.');
    return lines.join('\n\n');
  }

  const replies = {
    Parcela: [
      'Entendo. Qual parcela ficaria confortável para você? Posso consultar entrada e prazo com o banco e te mostrar como cada opção afeta o valor total.',
      'Podemos rever a condição. Você prefere ajustar a entrada ou consultar outro prazo com o banco?',
      'Posso pedir ao banco uma segunda cotação para comparar a parcela, o prazo e o total a pagar. Qual valor mensal faz sentido para você?',
      'Se você quiser manter o prazo, posso procurar uma opção no estoque que caiba melhor no orçamento. Tem algum item do carro que você quer manter?',
    ],
    Entrada: [
      'Qual valor você prefere usar de entrada? Posso pedir ao banco uma cotação com esse valor e te mostrar como ficam as parcelas.',
      'Dá para consultar uma condição com uma entrada menor. Qual valor você quer preservar para outras despesas da compra?',
      'Posso comparar as duas entradas que você está considerando e separar a diferença na parcela e no total. Quais valores quer simular com o banco?',
      'Se a ideia é usar o seu carro como parte da entrada, eu separo a avaliação da troca e o valor em dinheiro. Você já tem um valor de entrada em mente?',
    ],
    'Juros e CET': [
      'Posso pedir ao banco o CET e o total a pagar dessa cotação. Assim você consegue comparar com a outra opção usando o mesmo prazo e a mesma entrada.',
      'Se você já tem uma cotação de outro banco, me diga o prazo, a entrada e o CET. Posso conferir se estamos comparando as mesmas condições.',
      'Quer que eu peça o detalhamento da cotação? Aí você consegue ver o que é juros e quais tarifas ou outros custos estão incluídos.',
      'Posso verificar se há outra cotação disponível. Para facilitar a comparação, quer manter a mesma entrada e quantidade de parcelas?',
    ],
    Preço: [
      'Entendo sua preocupação com o preço. Qual valor você tinha em mente? Posso conferir se existe uma condição que faça sentido para você.',
      'Faz sentido comparar. Além do valor, o que você mais precisa nesse carro? Assim eu confirmo se essa unidade é a melhor opção para você.',
      'Posso verificar a condição à vista para essa unidade. Qual faixa de preço você quer respeitar?',
      'Se esse carro passar do seu limite, posso procurar uma opção com os equipamentos que mais importam para você. O que é indispensável?',
    ],
    Troca: [
      'Entendo que a avaliação da troca pesa na decisão. Podemos olhar juntos a diferença final a pagar. Que valor você esperava receber no seu carro?',
      'Posso revisar os dados da avaliação com você. O que mais influenciou a sua expectativa de valor para a troca?',
      'Seu veículo ainda tem saldo para quitar? Se tiver, eu separo o valor da avaliação e o crédito líquido para você ver quanto entra na negociação.',
      'Se você já tem outra avaliação, podemos comparar a diferença final nas duas propostas. Quanto ficaria para pagar pelo outro carro depois da troca?',
    ],
    Concorrente: [
      'Vale comparar as duas propostas com calma. Qual é a versão e o ano do outro carro? Assim consigo verificar equipamentos e condições equivalentes para te ajudar a decidir.',
      'Ótimo ter outra referência. O que chamou mais sua atenção na outra proposta: valor, equipamento ou condição de pagamento?',
      'Se quiser, me mande o link do anúncio. Eu confiro ano, versão e quilometragem para te mostrar as diferenças que conseguimos verificar.',
      'Podemos colocar as duas propostas lado a lado. Qual condição você quer comparar primeiro: preço à vista, troca ou financiamento?',
    ],
    Garantia: [
      'Posso te confirmar a cobertura, o prazo e as condições dessa unidade antes de você decidir. Qual ponto da garantia é mais importante para você?',
      'Boa pergunta. Quer que eu separe as informações de garantia e do laudo dessa unidade para você conferir?',
      'Quer que eu verifique se essa unidade ainda tem garantia de fábrica e quais condições se aplicam à transferência?',
      'Posso confirmar com a loja onde o atendimento é feito e quais itens constam na cobertura. Você tem dúvida sobre algum componente em especial?',
    ],
    'Laudo e histórico': [
      'Posso confirmar se temos o laudo dessa unidade e te mostrar os apontamentos disponíveis. Tem alguma parte do histórico que você quer conferir primeiro?',
      'Entendo a preocupação. Vou verificar o que consta na documentação sobre sinistro ou leilão e te informar o que estiver registrado.',
      'Quer que eu confira quais revisões estão registradas e se a unidade tem manual e chave reserva?',
      'Posso separar o que temos de laudo e comprovantes de manutenção para vermos juntos. Você prefere receber o material ou conferir na loja?',
    ],
    'Quilometragem e estado': [
      'Posso confirmar a quilometragem atual dessa unidade. Você quer que eu confira também o estado dos pneus e do interior?',
      'Se você estiver comparando dois carros, posso colocar quilometragem e histórico de revisão lado a lado. Qual é o ano da outra unidade?',
      'Posso pedir uma foto recente do painel e das partes que você quer avaliar. Tem algum detalhe do carro que preocupa você?',
      'Se a prioridade é rodar menos, posso buscar outras unidades com quilometragem abaixo do limite que você tem em mente. Qual seria esse limite?',
    ],
    Disponibilidade: [
      'Vou confirmar se essa unidade segue disponível e em qual loja ela está. Você tem preferência por alguma unidade da Comeri?',
      'Posso consultar se o carro pode ser visto hoje. Qual período funciona melhor para você?',
      'Se essa unidade já tiver saído, posso conferir outra com a mesma versão ou uma faixa de preço parecida. Qual critério é mais importante?',
      'Antes de você sair de casa, posso confirmar se o carro está fisicamente na loja. De qual cidade você vem?',
    ],
    'Visita e test-drive': [
      'Posso consultar um horário para você ver a unidade e fazer um test-drive. Para você é melhor de manhã ou à tarde?',
      'Me diga o dia que funciona melhor. Eu confirmo a unidade, o endereço e a disponibilidade antes de você ir.',
      'Se você vier com seu carro, posso verificar se a equipe consegue combinar a visita com a avaliação da troca. Que dia é melhor para você?',
      'Você quer experimentar essa unidade ou comparar dois modelos na mesma visita? Posso consultar o que estará disponível no horário.',
    ],
    Documentação: [
      'Posso confirmar com a loja os documentos para a transferência e o que já está incluído na proposta. Você vai comprar como pessoa física ou jurídica?',
      'Quer que eu verifique a situação do licenciamento e se há algum valor de documentação a considerar antes de avançarmos?',
      'Posso separar os custos da negociação e os de documentação para você saber o que entra em cada etapa. Sua dúvida é sobre transferência ou emplacamento?',
      'Vou confirmar o prazo previsto de liberação da documentação com a equipe. Você precisa do veículo até alguma data específica?',
    ],
    Reserva: [
      'Posso consultar se essa unidade está disponível para reserva e te explicar o prazo e as condições antes de qualquer pagamento.',
      'Você precisa que eu verifique se conseguimos segurar a unidade até a sua visita? Qual dia você consegue vir?',
      'Se houver sinal para reservar, confirmo com a loja o valor e as regras de devolução. Quer que eu consulte para essa unidade?',
      'Antes de falar em reserva, posso confirmar o status do carro e a condição negociada. Você prefere ver a unidade pessoalmente primeiro?',
    ],
    'Fotos e detalhes': [
      'Posso te mandar o álbum da unidade, se estiver disponível. Você quer ver mais do interior, da carroceria ou do porta-malas?',
      'Se tiver algum detalhe que o anúncio não mostra bem, me diga qual. Posso conferir com a loja se conseguimos uma foto atual.',
      'Posso verificar os equipamentos dessa versão e confirmar o que essa unidade tem. Qual item você está procurando?',
      'Quer que eu confira se dá para gravar um vídeo mostrando o painel, os bancos e o porta-malas dessa unidade?',
    ],
    'Vou pensar': [
      'Claro, fique à vontade. Tem algum ponto da proposta que eu possa esclarecer? Se fizer sentido, posso te chamar no horário que você preferir.',
      'Combinado. Quer que eu deixe um resumo com as condições para você analisar com calma?',
      'Sem problema. Se quiser conversar com alguém antes de decidir, posso preparar um resumo da proposta para vocês compararem juntos.',
      'Certo. Se você quiser retomar depois, podemos combinar um dia para eu confirmar a disponibilidade e atualizar a condição.',
    ],
    Outro: [
      'Entendi. Qual ponto da proposta você gostaria de revisar primeiro? Assim consigo te responder com uma opção mais alinhada ao que você precisa.',
      'Obrigado por me contar. O que precisaria ficar mais claro para decidirmos juntos o próximo passo?',
      'Posso conferir a informação com a equipe da loja. Qual detalhe você quer que eu confirme antes de continuar?',
      'Me conta o que pesa mais na sua escolha hoje. Posso organizar a resposta em torno desse ponto.',
    ],
  };

  const objectionPatterns = [
    ['Laudo e histórico', /\b(laudo|sinistro|leilao|historico|revisao|revisoes|batida|chave reserva|manual do proprietario)\b/],
    ['Documentação', /\b(document\w*|transferencia|licenciamento|ipva|emplacamento)\b/],
    ['Reserva', /\b(reserv\w*|sinal|segurar (o carro|a unidade))\b/],
    ['Garantia', /\b(garantia|cobertura)\b/],
    ['Troca', /\b(troca|avaliacao|meu carro|meu veiculo|quitacao|quitar)\b/],
    ['Juros e CET', /\b(juros|cet|taxa|tarifas?|custo efetivo|total a pagar)\b/],
    ['Parcela', /\b(parcel\w*|prestacao|\d{2}\s*x)\b/],
    ['Entrada', /\b(entrada|valor inicial|sem entrada)\b/],
    ['Parcela', /\b(financiamento)\b/],
    ['Quilometragem e estado', /\b(quilometragem|quantos km|quanto rodou|\d+\s*km|rodagem|pneus?|conservacao)\b/],
    ['Visita e test-drive', /\b(visita|test[ -]?drive|teste de conducao|horario|endereco|ir (na|ate a) loja|ver pessoalmente)\b/],
    ['Fotos e detalhes', /\b(fotos?|album|videos?|equipamentos?|porta[ -]malas|interior|carroceria)\b/],
    ['Disponibilidade', /\b(disponivel|disponibilidade|ainda tem|ja vendeu|em estoque|pronta entrega)\b/],
    ['Concorrente', /\b(concorrente|outra loja|outra concessionaria|outro carro|outro anuncio|outra proposta)\b/],
    ['Preço', /\b(preco|caro|cara|barato|barata|desconto|valor a vista|melhor valor)\b/],
    ['Vou pensar', /\b(pensar|depois|decidir|conversar|vou ver|vou analisar)\b/],
  ];

  function detectObjection(message) {
    const value = norm(message);
    return objectionPatterns.find(([, pattern]) => pattern.test(value))?.[0] ?? 'Outro';
  }

  root.Giro = { catalog, terms, kinds, labels, clean, number, brl, formatNumber, norm, fullPlate, plateSuffix, hasTrade, hasFinance, vehicleName, shortName, dateKey, dateLabel, emptyProposal, seed, evaluate, deal, monthly, proposalMessage, replies, detectObjection };
  if (typeof module === 'object' && module.exports) module.exports = root.Giro;
})(globalThis);
