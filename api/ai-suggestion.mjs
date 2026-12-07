import demo from '../ai-scenarios.js';
import { setTimeout as delay } from 'node:timers/promises';
import { currentProfile, json, sameOrigin } from './session.mjs';

const { canTestAi, scenarios } = demo;
const endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';
const generating = new Set();

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return json(res, 405, { error: 'Método indisponível.' });
  }
  if (!sameOrigin(req)) return json(res, 403, { error: 'Origem inválida.' });
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
    return json(res, 415, { error: 'Formato inválido.' });
  }

  let session;
  try {
    session = currentProfile(req.headers.cookie);
  } catch {
    return json(res, 503, { error: 'Não foi possível verificar a sessão.' });
  }
  if (!session) return json(res, 401, { error: 'Entre novamente no Giro para usar o teste.' });
  if (!canTestAi(session.profileId)) return json(res, 403, { error: 'Teste disponível para os perfis de vendedor.' });

  const input = req.body;
  if (!input || typeof input !== 'object' || Object.keys(input).length !== 1 ||
      typeof input.scenario !== 'string' || !Object.hasOwn(scenarios, input.scenario)) {
    return json(res, 400, { error: 'Selecione um cenário de teste.' });
  }
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return json(res, 503, { error: 'A chave do Gemini ainda não está disponível neste ambiente.' });
  if (generating.has(session.profileId)) return json(res, 429, { error: 'Aguarde a sugestão em andamento.' });

  generating.add(session.profileId);
  try {
    const { context, message } = scenarios[input.scenario];
    const request = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: 'Escreva apenas uma sugestão de resposta de WhatsApp em português do Brasil, com até três frases e tom profissional. Use somente os fatos informados. Mantenha os valores e condições da proposta. Não invente preço, desconto, disponibilidade, garantia, horário ou aprovação de crédito. Quando faltar confirmação, proponha verificar. Não inclua nome ou dados pessoais.' }] },
        contents: [{ role: 'user', parts: [{ text: `Contexto fictício: ${context}\nMensagem fictícia do cliente: ${message}` }] }],
        generationConfig: { maxOutputTokens: 384, thinkingConfig: { thinkingLevel: 'MINIMAL' } },
      }),
    };
    let response = await fetch(endpoint, request);
    if (response.status === 503) {
      await response.body?.cancel();
      await delay(750, undefined, { signal: request.signal });
      response = await fetch(endpoint, request);
    }
    if (response.status === 429) return json(res, 429, { error: 'O limite do Gemini foi atingido. Tente mais tarde.' });
    if (!response.ok) {
      console.warn('Falha na resposta do Gemini', response.status);
      if (response.status === 503) {
        return json(res, 503, { error: 'O Gemini está temporariamente indisponível. Tente novamente em alguns instantes.' });
      }
      return json(res, 502, { error: 'O Gemini não aceitou a consulta. Informe a equipe responsável pelo Giro.' });
    }

    const result = await response.json();
    const candidate = result.candidates?.[0];
    const suggestion = candidate?.content?.parts?.filter((part) => !part.thought && typeof part.text === 'string')
      .map((part) => part.text).join('\n').trim();
    if (!suggestion || candidate.finishReason !== 'STOP') {
      return json(res, 502, { error: 'O Gemini não retornou uma sugestão completa. Tente novamente.' });
    }
    return json(res, 200, { suggestion });
  } catch {
    return json(res, 502, { error: 'Não foi possível gerar a sugestão. Tente novamente.' });
  } finally {
    generating.delete(session.profileId);
  }
}
