/**
 * Cloudflare Worker - Proxy de Streaming e Mídia
 * Mapeamento automático de Referer e Origin baseado no play-v1 e play-v3.
 */

// Mapeamento de fontes conhecidas do seu servidor
function detectHeaders(targetUrl, customReferer) {
  // 1. Se veio um 'r' na query string, usa com prioridade
  if (customReferer) {
    try {
      const origin = new URL(customReferer).origin;
      return { Referer: customReferer, Origin: origin };
    } catch (_) {}
  }

  const u = new URL(targetUrl);
  const host = u.hostname.toLowerCase();

  // 2. Google Video / Blogger (ViewPlayer)
  if (host.includes('googlevideo.com') || host.includes('blogger.com')) {
    return {
      Referer: 'https://www.blogger.com/',
      Origin: 'https://www.blogger.com',
    };
  }

  // 3. LoadVid / SprintCDN
  if (host.includes('loadvid') || host.includes('sprintcdn')) {
    return {
      Referer: 'https://cdn.loadvid.com/',
      Origin: 'https://cdn.loadvid.com',
    };
  }

  // 4. Byse (Bysebuho, Byseqekaho, n1mwq, Byse.sx, owphbf, r66nv9ed, etc.)
  if (
    /(byse|owphbf|r66nv9ed|n1mwq|embedplaybyse|fpgvjbo5k8c8rd)/i.test(host)
  ) {
    if (host.includes('byseqekaho')) {
      return {
        Referer: 'https://byseqekaho.com/',
        Origin: 'https://byseqekaho.com',
      };
    }
    if (host.includes('fpgvjbo5k8c8rd')) {
      return {
        Referer: 'https://fpgvjbo5k8c8rd.org/',
        Origin: 'https://fpgvjbo5k8c8rd.org',
      };
    }
    return {
      Referer: 'https://bysebuho.com/',
      Origin: 'https://bysebuho.com',
    };
  }

  // 5. FSHD / Venom / CDNs numéricas (112234152.xyz, 00000410.xyz)
  if (/(fshd\.link|venom\.|112234152|00000410)/i.test(host)) {
    return {
      Referer: 'https://fshd.link/',
      Origin: 'https://fshd.link',
    };
  }

  // 6. Vidara / Vids.st / Czzbgnw / Vabiou / HlsWish / PlayerWish
  if (
    /(vidara|vids\.st|czzbgnw|vabiou|hlswish|playerwish|helvid)/i.test(host)
  ) {
    return {
      Referer: `${u.protocol}//${u.host}/`,
      Origin: `${u.protocol}//${u.host}`,
    };
  }

  // 7. Fallback inteligente: usa o próprio domínio do arquivo
  return {
    Referer: `${u.protocol}//${u.host}/`,
    Origin: `${u.protocol}//${u.host}`,
  };
}

export default {
  async fetch(request) {
    // Trata CORS preflight da TV / navegador
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
          'Access-Control-Allow-Headers': '*',
          'Access-Control-Max-Age': '86400',
        },
      });
    }

    try {
      const url = new URL(request.url);
      let target = url.searchParams.get('u') || url.searchParams.get('url');
      if (!target) {
        return new Response('URL ausente (?u=)', { status: 400 });
      }

      try {
        target = decodeURIComponent(target);
      } catch (_) {}

      const customReferer = url.searchParams.get('r') || url.searchParams.get('referer');
      const { Referer, Origin } = detectHeaders(target, customReferer);

      // Prepara os cabeçalhos para o servidor de origem
      const upstreamHeaders = {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        'Accept': '*/*',
        'Referer': Referer,
        'Origin': Origin,
      };

      // Range para Seek (avançar/voltar o filme sem travar)
      const range = request.headers.get('Range');
      if (range) {
        upstreamHeaders['Range'] = range;
      }

      const upstreamRes = await fetch(target, {
        method: request.method,
        headers: upstreamHeaders,
        redirect: 'follow',
      });

      // Configura a resposta com CORS liberado para o player da TV
      const resHeaders = new Headers(upstreamRes.headers);
      resHeaders.set('Access-Control-Allow-Origin', '*');
      resHeaders.set('Access-Control-Expose-Headers', '*');

      // Segmentos de vídeo recebem cache de 24h na borda da Cloudflare
      const isSegment = /\.(?:ts|m4s|mp4|png|aac|key|bin)(?:\?|$)/i.test(target);
      if (isSegment && upstreamRes.status >= 200 && upstreamRes.status < 300) {
        resHeaders.set('Cache-Control', 'public, max-age=86400, s-maxage=86400');
      } else {
        resHeaders.set('Cache-Control', 'no-store');
      }

      // Repasse direto via streaming sem consumir memória
      return new Response(upstreamRes.body, {
        status: upstreamRes.status,
        headers: resHeaders,
      });

    } catch (err) {
      return new Response(`Erro no Worker: ${err.message}`, { status: 502 });
    }
  },
};
