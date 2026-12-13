const { config } = require('../config/env');

function isLocalBaseUrl(baseUrl) {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(baseUrl);
}

function stripJsonCodeFences(text) {
  const trimmed = String(text || '').trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

/**
 * Small OpenAI-compatible provider wrapping both embeddings and chat completions.
 * Configured via .env (AI_BASE_URL, AI_API_KEY, EMBEDDING_MODEL, LLM_MODEL).
 */
function createProvider(aiConfig = config.ai, fetchFn = fetch) {
  const baseUrl = (aiConfig.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const apiKey = aiConfig.apiKey || '';
  const embeddingModel = aiConfig.embeddingModel || 'text-embedding-3-small';
  const llmModel = aiConfig.llmModel || 'gpt-4o-mini';

  function buildHeaders() {
    if (!apiKey && !isLocalBaseUrl(baseUrl)) {
      throw new Error('AI_API_KEY is not configured. Set it in your .env file.');
    }
    const headers = { 'Content-Type': 'application/json' };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }
    return headers;
  }

  async function embedTexts(texts, batchSize = 64) {
    if (!Array.isArray(texts) || texts.length === 0) {
      return [];
    }

    const headers = buildHeaders();
    const embeddings = [];

    for (let i = 0; i < texts.length; i += batchSize) {
      const batch = texts.slice(i, i + batchSize);
      const response = await fetchFn(`${baseUrl}/embeddings`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: embeddingModel,
          input: batch,
        }),
      });

      if (!response.ok) {
        const bodyText = await response.text();
        throw new Error(`Embedding API error (${response.status}): ${bodyText.slice(0, 300)}`);
      }

      const payload = await response.json();
      if (!payload || !Array.isArray(payload.data)) {
        throw new Error('Invalid embedding API response: missing data array.');
      }

      const sorted = [...payload.data].sort((a, b) => a.index - b.index);
      for (const item of sorted) {
        embeddings.push(item.embedding);
      }
    }

    return embeddings;
  }

  async function generateStructuredJson({ systemPrompt, userPrompt, temperature = 0.1 }) {
    const headers = buildHeaders();
    const response = await fetchFn(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: llmModel,
        temperature,
        response_format: { type: 'json_object' },
        messages: [
          { role: roleName('system'), content: systemPrompt },
          { role: roleName('user'), content: userPrompt },
        ],
      }),
    });

    if (!response.ok) {
      const bodyText = await response.text();
      throw new Error(`LLM API error (${response.status}): ${bodyText.slice(0, 300)}`);
    }

    const payload = await response.json();
    const rawContent = payload?.choices?.[0]?.message?.content;
    if (!rawContent) {
      throw new Error('Invalid LLM API response: missing message content.');
    }

    return parseStructuredJson(rawContent);
  }

  async function streamStructuredJson({
    systemPrompt,
    userPrompt,
    temperature = 0.1,
    onToken,
  }) {
    const headers = buildHeaders();
    const response = await fetchFn(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: llmModel,
        temperature,
        stream: true,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });

    if (!response.ok) {
      const bodyText = await response.text();
      throw new Error(`LLM API error (${response.status}): ${bodyText.slice(0, 300)}`);
    }

    // Fallback if a provider ignores stream:true and returns plain JSON.
    const contentType = response.headers?.get?.('content-type') || '';
    if (contentType.includes('application/json') || !response.body?.getReader) {
      const payload = await response.json();
      const rawContent = payload?.choices?.[0]?.message?.content;
      if (!rawContent) {
        throw new Error('Invalid LLM API response: missing message content.');
      }
      if (typeof onToken === 'function') onToken(rawContent);
      return parseStructuredJson(rawContent);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let accumulated = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const data = trimmed.slice(5).trim();
        if (!data || data === '[DONE]') continue;

        try {
          const parsed = JSON.parse(data);
          const delta = parsed?.choices?.[0]?.delta?.content;
          if (typeof delta === 'string' && delta.length > 0) {
            accumulated += delta;
            if (typeof onToken === 'function') onToken(delta);
          }
        } catch {
          // Ignore incomplete or keepalive SSE frames.
        }
      }
    }

    if (!accumulated.trim()) {
      throw new Error('LLM stream ended without content.');
    }

    return parseStructuredJson(accumulated);
  }

  return {
    embedTexts,
    generateStructuredJson,
    streamStructuredJson,
  };
}

function roleName(role) {
  return role;
}

function parseStructuredJson(rawContent) {
  const cleaned = stripJsonCodeFences(rawContent);
  try {
    return JSON.parse(cleaned);
  } catch (error) {
    throw new Error(`LLM returned invalid JSON: ${error.message}`);
  }
}

module.exports = {
  createProvider,
  stripJsonCodeFences,
};
