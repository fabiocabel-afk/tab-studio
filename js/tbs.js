/* Tab Studio — formato próprio .tbs
   Guarda a música exatamente como ela está no app (tudo o que o alphaTab sabe representar,
   inclusive o que o Guitar Pro não aceita, como bend livre com muitos pontos).
   Arquivo: "TBS1" + gzip( linha de cabeçalho em JSON + "\n" + a música em JSON ).
   Tudo síncrono (fflate), para servir nos mesmos lugares onde hoje se lê um .gp. */
(function () {
  'use strict';
  const at = window.alphaTab, ff = window.fflate;
  const MAGIC = [0x54, 0x42, 0x53, 0x31];   // "TBS1"
  const enc = new TextEncoder(), dec = new TextDecoder();
  function isTbs(b) { return !!b && b.length > 8 && MAGIC.every((c, i) => b[i] === c); }
  // texto da música (JSON) → bytes .tbs
  function pack(headObj, scoreJson) {
    const body = ff.gzipSync(enc.encode(JSON.stringify(headObj) + '\n' + scoreJson), { level: 6, mtime: 0 });
    const out = new Uint8Array(MAGIC.length + body.length); out.set(MAGIC, 0); out.set(body, MAGIC.length);
    return out;
  }
  function unpack(b) {
    if (!isTbs(b)) throw new Error('não é um arquivo .tbs');
    const txt = dec.decode(ff.gunzipSync(b.subarray(MAGIC.length)));
    const nl = txt.indexOf('\n'); if (nl < 0) throw new Error('arquivo .tbs incompleto');
    let head; try { head = JSON.parse(txt.slice(0, nl)); } catch (e) { throw new Error('cabeçalho do .tbs ilegível'); }
    if (!head || head.tbs !== 1) throw new Error('versão de .tbs desconhecida' + (head && head.tbs ? ' (' + head.tbs + ')' : ''));
    return { head, json: txt.slice(nl + 1) };
  }
  // música → bytes .tbs, conferidos: reabre o que foi gerado e compara com a música aberta
  function encode(score, settings, app) {
    const json = at.model.JsonConverter.scoreToJson(score);
    const head = { tbs: 1, app: 'Tab Studio ' + (app || ''), saved: new Date().toISOString(), title: score.title || '', tracks: score.tracks.length, bars: score.masterBars.length };
    if (score.__ts) head.ts = score.__ts;   // dados do Tab Studio que o Guitar Pro não tem (ex.: tons da música)
    const data = pack(head, json);
    const back = unpack(data);
    if (back.json !== json) throw new Error('a conferência do .tbs não bateu (o conteúdo relido é diferente)');
    const sc2 = at.model.JsonConverter.jsonToScore(back.json, settings); if (back.head.ts) sc2.__ts = back.head.ts;
    if (JSON.stringify(back.head.ts || null) !== JSON.stringify(score.__ts || null)) throw new Error('a conferência do .tbs não bateu (dados do app)');
    if (sc2.masterBars.length !== score.masterBars.length || sc2.tracks.length !== score.tracks.length) throw new Error('a conferência do .tbs não bateu (compassos/trilhas)');
    return { data, score: sc2 };
  }
  function decode(b, settings) { const u = unpack(b), sc = at.model.JsonConverter.jsonToScore(u.json, settings); if (u.head.ts) sc.__ts = u.head.ts; return sc; }
  // abre qualquer formato: .tbs pelo nosso leitor, o resto pelo alphaTab (Guitar Pro, MusicXML…)
  function parse(b, settings) { return isTbs(b) ? decode(b, settings) : at.importer.ScoreLoader.loadScoreFromBytes(b, settings); }
  window.TBS = { isTbs, encode, decode, parse, unpack, EXT: '.tbs' };
})();
