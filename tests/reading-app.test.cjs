const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { mkdtemp, readFile, rm } = require('node:fs/promises');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { pathToFileURL } = require('node:url');

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  const profile = await mkdtemp(join(tmpdir(), 'julia-reading-test-'));
  const chrome = spawn(process.env.CHROME_BIN || 'google-chrome', [
    '--headless=new', '--disable-gpu', '--no-first-run',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'
  ], { stdio: 'ignore' });
  let spawnError;
  chrome.on('error', error => { spawnError = error; });
  let ws;

  try {
    let port;
    for (let i = 0; i < 100; i++) {
      if (spawnError) throw spawnError;
      if (chrome.exitCode !== null || chrome.signalCode !== null) {
        throw new Error(`Chrome exited: ${chrome.exitCode ?? chrome.signalCode}`);
      }
      try {
        port = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0];
        break;
      } catch {
        await delay(100);
      }
    }
    assert.ok(port, 'Chrome did not start');
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    ws = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });

    let id = 0;
    const pending = new Map();
    const exceptions = [];
    ws.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      if (message.method === 'Runtime.exceptionThrown') {
        exceptions.push(message.params.exceptionDetails.text);
      }
      if (!message.id || !pending.has(message.id)) return;
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    });
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const current = ++id;
      pending.set(current, { resolve, reject });
      ws.send(JSON.stringify({ id: current, method, params }));
    });
    const evaluate = async expression => {
      const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) {
        throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      }
      return result.result.value;
    };
    const waitFor = async expression => {
      for (let i = 0; i < 100; i++) {
        if (await evaluate(expression).catch(() => false)) return;
        await delay(100);
      }
      throw new Error(`Timed out waiting for ${expression}`);
    };
    const setWidth = width => send('Emulation.setDeviceMetricsOverride', {
      width, height: 900, deviceScaleFactor: 1, mobile: false
    });
    const openingGeometry = `(() => {
      const pac = pacmanEl.getBoundingClientRect();
      const first = chars[0].getBoundingClientRect();
      const wrap = wrapEl.getBoundingClientRect();
      return { pacLeft: pac.left, pacRight: pac.right, firstLeft: first.left,
        innerLeft: wrap.left + wrapEl.clientLeft, eaten: chars[0].classList.contains('eaten') };
    })()`;
    const assertOpeningVisible = geometry => {
      assert.ok(geometry.pacRight <= geometry.firstLeft - 2, `Pac-Man covers the first word: ${JSON.stringify(geometry)}`);
      assert.ok(geometry.pacLeft >= geometry.innerLeft - 0.5, `Pac-Man is clipped: ${JSON.stringify(geometry)}`);
      assert.equal(geometry.eaten, false);
    };
    const waitForPlacement = () => evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Network.enable');
    await send('Network.setBlockedURLs', { urls: ['https://*', 'http://*'] });
    await setWidth(1440);
    await send('Page.navigate', { url: pathToFileURL(join(__dirname, '..', 'index.html')).href });
    await waitFor("document.readyState === 'complete' && document.querySelectorAll('.story-btn').length === 12");
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.tabs [role=tab]')].map(tab => tab.id)"),
      ['tab1Btn', 'tab4Btn', 'tab2Btn', 'tab5Btn', 'tab3Btn', 'tab6Btn']);
    await waitForPlacement();
    assertOpeningVisible(await evaluate(openingGeometry));
    assertOpeningVisible(await evaluate(`(() => { startBtn.click(); return ${openingGeometry}; })()`));
    await evaluate("resetBtn.click()");
    assertOpeningVisible(await evaluate(openingGeometry));
    await evaluate("nextIndex = chars.length - 1; startBtn.click()");
    await waitFor("celebrationBanner.classList.contains('visible')");
    await evaluate("nextStoryBtn.click()");
    await waitForPlacement();
    assertOpeningVisible(await evaluate(openingGeometry));
    await delay(1000);
    assertOpeningVisible(await evaluate(openingGeometry));

    const data = await evaluate(`({
      ids: Object.keys(stories).map(Number),
      meta: Object.keys(storyMeta).map(Number),
      messages: Object.keys(celebrationTexts).map(Number),
      crystals: CRYSTAL_CHAPTERS,
      stars: STAR_CHAPTERS,
      suns: SUN_CHAPTERS,
      photos: PHOTO_CHAPTERS,
      music: MUSIC_CHAPTERS,
      crystalSlots: [...crystalsContainer.querySelectorAll('[data-chapter]')].map(e => Number(e.dataset.chapter)),
      starSlots: [...starsContainer.querySelectorAll('[data-chapter]')].map(e => Number(e.dataset.chapter)),
      sunSlots: [...sunsContainer.querySelectorAll('[data-chapter]')].map(e => Number(e.dataset.chapter)),
      photoSlots: [...photosContainer.querySelectorAll('[data-chapter]')].map(e => Number(e.dataset.chapter)),
      musicSlots: [...musicContainer.querySelectorAll('[data-chapter]')].map(e => Number(e.dataset.chapter)),
      allStoryTexts: Object.values(stories).concat(Object.values(storyMeta).map(meta => meta.title), Object.values(celebrationTexts)),
      adventureTexts: Object.values(stories).slice(12).concat(Object.values(celebrationTexts).slice(12)),
      adventureIntros: [13, 25, 37].map(n => stories[n]),
      crystalChapters: Object.values(stories).slice(12, 24),
      gardenChapters: Object.values(stories).slice(24, 36),
      spainChapters: Object.values(stories).slice(36, 48),
      congoChapters: Object.values(stories).slice(48, 60),
      concertChapters: Object.values(stories).slice(60, 72),
      newStories: Object.values(stories).slice(24).map(s => s.trim().split(/\\s+/).length)
    })`);
    const ids = Array.from({ length: 72 }, (_, i) => i + 1);
    assert.deepEqual(data.ids, ids);
    assert.deepEqual(data.meta, ids);
    assert.deepEqual(data.messages, ids);
    assert.deepEqual(data.crystals, [15, 17, 19, 21, 22, 24]);
    assert.deepEqual(data.stars, [26, 28, 30, 32, 34, 36]);
    assert.deepEqual(data.suns, [38, 40, 42, 44, 46, 48]);
    assert.deepEqual(data.photos, [50, 52, 54, 56, 58, 60]);
    assert.deepEqual(data.music, [62, 64, 66, 68, 70, 72]);
    assert.deepEqual(data.crystalSlots, data.crystals);
    assert.deepEqual(data.starSlots, data.stars);
    assert.deepEqual(data.sunSlots, data.suns);
    assert.deepEqual(data.photoSlots, data.photos);
    assert.deepEqual(data.musicSlots, data.music);
    assert.ok(data.adventureTexts.every(text => !/\bLina\b/.test(text)), 'Louise replaces Lina in the adventures');
    assert.ok(data.allStoryTexts.every(text => !/\bNoor\b/.test(text)), 'Elena replaces Noor in all stories');
    assert.ok(data.adventureIntros.every(text => /Julia/.test(text) && /zus Louise/.test(text)));
    assert.match(data.adventureIntros[0], /nichtje Elena/);
    assert.ok(data.crystalChapters.every(text => !/\bNoor\b/.test(text)));
    assert.ok(data.crystalChapters.filter(text => /\bElena\b/.test(text)).length >= 3);
    assert.match(data.gardenChapters[0], /nichtje Elena/);
    assert.equal((data.spainChapters[0].match(/\bElena\b/g) || []).length, 1);
    assert.match(data.adventureIntros[0], /Louise is een jaar ouder dan haar zus Julia/);
    assert.match(data.gardenChapters[0], /oma Bommie/);
    assert.match(data.gardenChapters[0], /sliepen met mama op het gelijkvloers/);
    assert.match(data.gardenChapters[0], /Papa werkte aan hun slaapkamer/);
    assert.ok(data.gardenChapters.filter(text => /\bBommie\b/.test(text)).length >= 4);
    for (const name of ['Elena', 'Robbe', 'Jaro']) {
      assert.match(data.spainChapters[0], new RegExp(`\\b${name}\\b`));
      assert.ok(data.spainChapters.filter(text => new RegExp(`\\b${name}\\b`).test(text)).length >= 3);
    }
    assert.match(data.spainChapters[0], /PePeRu woont in Andalusië/);
    assert.match(data.spainChapters[0], /Hij is de opa van alle vijf/);
    assert.match(data.spainChapters[0], /sportieve pet achterstevoren, de klep naar achteren/);
    assert.match(data.spainChapters[0], /Vooraan piept een grijze haarlok/);
    assert.match(data.spainChapters[2], /man met een pet achterstevoren/);
    assert.match(data.spainChapters[10], /pet met de klep naar achteren.*grijze haarlok/);
    assert.match(data.spainChapters[0], /De kinderen kwamen hem bezoeken/);
    assert.match(data.spainChapters[7], /Bommie is onze oma.*ons alle vijf/);
    assert.ok(data.allStoryTexts.every(text => !/(oma|opa) van Julia en Louise/.test(text)));
    assert.ok(data.adventureTexts.every(text => !/mama van (Robbe en Jaro|Jaro en Robbe)/.test(text)));
    for (const name of ['Robbe', 'Jaro', 'Elena', 'Julia', 'Louise']) {
      assert.match(data.congoChapters[0], new RegExp(`\\b${name}\\b`));
      assert.ok(data.congoChapters.filter(text => new RegExp(`\\b${name}\\b`).test(text)).length >= 3);
    }
    assert.match(data.congoChapters[0], /Democratische Republiek Congo.*Kinshasa/);
    assert.match(data.congoChapters[0], /Met hun oma Bommie/);
    assert.match(data.congoChapters[3], /Bommie en de mama van Amina/);
    assert.ok(data.congoChapters.filter(text => /\bBommie\b/.test(text)).length >= 3);
    assert.match(data.congoChapters[4], /regenwoud/);
    assert.match(data.congoChapters[5], /langs een rivier/);
    assert.ok(data.allStoryTexts.every(text => !/\b(Brazzaville|Odzala-Kokoua|Mambili)\b/.test(text)));
    for (const name of ['Julia', 'Louise', 'Elena', 'Robbe', 'Jaro']) {
      assert.match(data.concertChapters[0], new RegExp(`\\b${name}\\b`));
      assert.ok(data.concertChapters.filter(text => new RegExp(`\\b${name}\\b`).test(text)).length >= 3);
    }
    assert.match(data.concertChapters[0], /Bommie is de oma van Julia, Louise, Elena, Robbe en Jaro/);
    assert.match(data.concertChapters[0], /Ze is sopraan: zij zingt met een hoge stem/);
    assert.match(data.concertChapters[0], /Het koor zou al gauw een belangrijk concert in Leuven geven/);
    assert.match(data.concertChapters[4], /Het concert zou al gauw beginnen/);
    assert.match(data.gardenChapters[8], /Het was een vuurvliegje.*Zijn lichtje was bijna uit.*Julia nam het zacht/);
    assert.ok(data.newStories.every(count => count >= 40 && count <= 85), 'New chapters should be short');

    await evaluate("localStorage.setItem(STORAGE_KEY, JSON.stringify([15, 17, 19, 21, 22, 24])); location.reload()");
    await waitFor("document.readyState === 'complete' && document.querySelectorAll('.story-btn').length === 12");
    await evaluate("tab2Btn.click()");
    assert.equal(await evaluate("crystalLabel.textContent"), 'Lichtkristallen: 6 / 6');
    await evaluate("tab3Btn.click()");
    assert.equal(await evaluate("storyGrid.querySelectorAll('.story-btn').length"), 12);
    assert.equal(await evaluate("starLabel.textContent"), 'Toversterren: 0 / 6');
    assert.equal(await evaluate("storyBadge.textContent.includes('Verhaal 25')"), true);
    await waitForPlacement();
    assertOpeningVisible(await evaluate(openingGeometry));

    await evaluate("speedSlider.value = '30'; speedSlider.dispatchEvent(new Event('input')); startBtn.click()");
    await delay(300);
    await evaluate("pauseBtn.click()");
    const eaten = await evaluate("document.querySelectorAll('.char.eaten').length");
    assert.ok(eaten > 0, 'Start should eat letters');
    await delay(200);
    assert.equal(await evaluate("document.querySelectorAll('.char.eaten').length"), eaten);
    await evaluate("resetBtn.click()");
    assert.equal(await evaluate("document.querySelectorAll('.char.eaten').length"), 0);

    await evaluate("nextIndex = chars.length - 1; startBtn.click()");
    await waitFor("celebrationBanner.classList.contains('visible')");
    assert.equal(await evaluate("starLabel.textContent"), 'Toversterren: 0 / 6');

    for (let i = 0; i < data.stars.length; i++) {
      const chapter = data.stars[i];
      await evaluate(`loadStory(${chapter}); nextIndex = chars.length - 1; startBtn.click()`);
      await waitFor("celebrationBanner.classList.contains('visible')");
      assert.equal(await evaluate("starLabel.textContent"), `Toversterren: ${i + 1} / 6`);
      assert.equal(await evaluate(`starsContainer.querySelector('[data-chapter="${chapter}"]').classList.contains('just-unlocked')`), true);
    }
    await evaluate("loadStory(36); nextIndex = chars.length - 1; startBtn.click()");
    await waitFor("celebrationBanner.classList.contains('visible')");
    assert.equal(await evaluate("starLabel.textContent"), 'Toversterren: 6 / 6');
    assert.equal(await evaluate("starsContainer.querySelector('[data-chapter=\"36\"]').classList.contains('just-unlocked')"), false);
    assert.equal(await evaluate("nextStoryBtn.textContent"), 'Terug naar verhaal 25 ↺');
    await evaluate("nextStoryBtn.click()");
    assert.equal(await evaluate("storyBadge.textContent.includes('Verhaal 25')"), true);
    assert.equal(await evaluate("tab3Btn.getAttribute('aria-selected')"), 'true');

    await evaluate("tab4Btn.click()");
    assert.equal(await evaluate("storyGrid.querySelectorAll('.story-btn').length"), 12);
    assert.equal(await evaluate("sunLabel.textContent"), 'Zonnetjes: 0 / 6');
    assert.equal(await evaluate("storyBadge.textContent.includes('Verhaal 37')"), true);
    await evaluate("nextIndex = chars.length - 1; startBtn.click()");
    await waitFor("celebrationBanner.classList.contains('visible')");
    assert.equal(await evaluate("sunLabel.textContent"), 'Zonnetjes: 0 / 6');
    await evaluate("nextStoryBtn.click()");
    assert.equal(await evaluate("storyBadge.textContent.includes('Verhaal 38')"), true);

    for (let i = 0; i < data.suns.length; i++) {
      const chapter = data.suns[i];
      await evaluate(`loadStory(${chapter}); nextIndex = chars.length - 1; startBtn.click()`);
      await waitFor("celebrationBanner.classList.contains('visible')");
      assert.equal(await evaluate("sunLabel.textContent"), `Zonnetjes: ${i + 1} / 6`);
      assert.equal(await evaluate(`sunsContainer.querySelector('[data-chapter="${chapter}"]').classList.contains('just-unlocked')`), true);
    }
    await evaluate("loadStory(48); nextIndex = chars.length - 1; startBtn.click()");
    await waitFor("celebrationBanner.classList.contains('visible')");
    assert.equal(await evaluate("sunLabel.textContent"), 'Zonnetjes: 6 / 6');
    assert.equal(await evaluate("sunsContainer.querySelector('[data-chapter=\"48\"]').classList.contains('just-unlocked')"), false);
    assert.equal(await evaluate("nextStoryBtn.textContent"), 'Terug naar verhaal 37 ↺');
    await evaluate("nextStoryBtn.click()");
    assert.equal(await evaluate("storyBadge.textContent.includes('Verhaal 37')"), true);
    assert.equal(await evaluate("tab4Btn.getAttribute('aria-selected')"), 'true');

    await evaluate("tab5Btn.click()");
    assert.equal(await evaluate("storyGrid.querySelectorAll('.story-btn').length"), 12);
    assert.equal(await evaluate("photoLabel.textContent"), 'Fotostickers: 0 / 6');
    assert.equal(await evaluate("storyBadge.textContent.includes('Verhaal 49')"), true);
    await evaluate("nextIndex = chars.length - 1; startBtn.click()");
    await waitFor("celebrationBanner.classList.contains('visible')");
    assert.equal(await evaluate("photoLabel.textContent"), 'Fotostickers: 0 / 6');
    await evaluate("nextStoryBtn.click()");
    assert.equal(await evaluate("storyBadge.textContent.includes('Verhaal 50')"), true);

    for (let i = 0; i < data.photos.length; i++) {
      const chapter = data.photos[i];
      await evaluate(`loadStory(${chapter}); nextIndex = chars.length - 1; startBtn.click()`);
      await waitFor("celebrationBanner.classList.contains('visible')");
      assert.equal(await evaluate("photoLabel.textContent"), `Fotostickers: ${i + 1} / 6`);
      assert.equal(await evaluate(`photosContainer.querySelector('[data-chapter="${chapter}"]').classList.contains('just-unlocked')`), true);
    }
    await evaluate("loadStory(60); nextIndex = chars.length - 1; startBtn.click()");
    await waitFor("celebrationBanner.classList.contains('visible')");
    assert.equal(await evaluate("photoLabel.textContent"), 'Fotostickers: 6 / 6');
    assert.equal(await evaluate("photosContainer.querySelector('[data-chapter=\"60\"]').classList.contains('just-unlocked')"), false);
    assert.equal(await evaluate("nextStoryBtn.textContent"), 'Terug naar verhaal 49 ↺');
    await evaluate("nextStoryBtn.click()");
    assert.equal(await evaluate("storyBadge.textContent.includes('Verhaal 49')"), true);
    assert.equal(await evaluate("tab5Btn.getAttribute('aria-selected')"), 'true');

    await evaluate("tab6Btn.click()");
    assert.equal(await evaluate("storyGrid.querySelectorAll('.story-btn').length"), 12);
    assert.equal(await evaluate("musicLabel.textContent"), 'Muzieknoten: 0 / 6');
    assert.equal(await evaluate("musicBar.classList.contains('visible') && !photoBar.classList.contains('visible')"), true);
    assert.equal(await evaluate("storyBadge.textContent.includes('Verhaal 61')"), true);
    await evaluate("nextIndex = chars.length - 1; startBtn.click()");
    await waitFor("celebrationBanner.classList.contains('visible')");
    assert.equal(await evaluate("musicLabel.textContent"), 'Muzieknoten: 0 / 6');
    await evaluate("nextStoryBtn.click()");
    assert.equal(await evaluate("storyBadge.textContent.includes('Verhaal 62')"), true);

    for (let i = 0; i < data.music.length; i++) {
      const chapter = data.music[i];
      await evaluate(`loadStory(${chapter}); nextIndex = chars.length - 1; startBtn.click()`);
      await waitFor("celebrationBanner.classList.contains('visible')");
      assert.equal(await evaluate("musicLabel.textContent"), `Muzieknoten: ${i + 1} / 6`);
      assert.equal(await evaluate(`musicContainer.querySelector('[data-chapter="${chapter}"]').classList.contains('just-unlocked')`), true);
    }
    await evaluate("loadStory(72); nextIndex = chars.length - 1; startBtn.click()");
    await waitFor("celebrationBanner.classList.contains('visible')");
    assert.equal(await evaluate("musicLabel.textContent"), 'Muzieknoten: 6 / 6');
    assert.equal(await evaluate("musicContainer.querySelector('[data-chapter=\"72\"]').classList.contains('just-unlocked')"), false);
    assert.equal(await evaluate("nextStoryBtn.textContent"), 'Terug naar verhaal 61 ↺');
    await evaluate("nextStoryBtn.click()");
    assert.equal(await evaluate("storyBadge.textContent.includes('Verhaal 61')"), true);
    assert.equal(await evaluate("tab6Btn.getAttribute('aria-selected')"), 'true');

    await evaluate("location.reload()");
    await waitFor("document.readyState === 'complete' && document.querySelectorAll('.story-btn').length === 12");
    await evaluate("tab6Btn.click()");
    assert.equal(await evaluate("musicLabel.textContent"), 'Muzieknoten: 6 / 6');
    await evaluate("tab5Btn.click()");
    assert.equal(await evaluate("photoLabel.textContent"), 'Fotostickers: 6 / 6');
    await evaluate("tab4Btn.click()");
    assert.equal(await evaluate("sunLabel.textContent"), 'Zonnetjes: 6 / 6');
    await evaluate("tab3Btn.click()");
    assert.equal(await evaluate("starLabel.textContent"), 'Toversterren: 6 / 6');
    await evaluate("tab2Btn.click()");
    assert.equal(await evaluate("crystalLabel.textContent"), 'Lichtkristallen: 6 / 6');
    await evaluate("loadStory(24); nextIndex = chars.length - 1; startBtn.click()");
    await waitFor("celebrationBanner.classList.contains('visible')");
    assert.equal(await evaluate("nextStoryBtn.textContent"), 'Terug naar verhaal 1 ↺');
    await evaluate("nextStoryBtn.click()");
    assert.equal(await evaluate("tab1Btn.getAttribute('aria-selected')"), 'true');
    assert.equal(await evaluate("tab2Btn.getAttribute('aria-selected')"), 'false');
    await evaluate("loadStory(12); nextIndex = chars.length - 1; startBtn.click()");
    await waitFor("celebrationBanner.classList.contains('visible')");
    await evaluate("nextStoryBtn.click()");
    assert.equal(await evaluate("storyBadge.textContent.includes('Verhaal 13')"), true);
    assert.equal(await evaluate("tab2Btn.getAttribute('aria-selected')"), 'true');

    await setWidth(390);
    await evaluate("tab6Btn.click()");
    assert.equal(await evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth"), true);
    await setWidth(320);
    assert.equal(await evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth"), true);
    await waitForPlacement();
    assertOpeningVisible(await evaluate(openingGeometry));
    const nextLine = await evaluate(`(() => {
      const top = chars[0].getBoundingClientRect().top;
      const index = chars.findIndex(ch => ch.textContent.trim() && ch.getBoundingClientRect().top > top + 1);
      if (index < 0) return null;
      placePacmanAt(index, true);
      const pac = pacmanEl.getBoundingClientRect();
      const target = chars[index].getBoundingClientRect();
      const wrap = wrapEl.getBoundingClientRect();
      return { pacLeft: pac.left, pacRight: pac.right, firstLeft: target.left,
        innerLeft: wrap.left + wrapEl.clientLeft, eaten: chars[index].classList.contains('eaten') };
    })()`);
    assert.ok(nextLine, 'Expected a wrapped line on mobile');
    assertOpeningVisible(nextLine);
    await evaluate("resetMusicProgressBtn.click()");
    assert.equal(await evaluate("musicLabel.textContent"), 'Muzieknoten: 0 / 6');
    await evaluate("tab5Btn.click()");
    assert.equal(await evaluate("photoLabel.textContent"), 'Fotostickers: 0 / 6');
    await evaluate("tab4Btn.click()");
    assert.equal(await evaluate("sunLabel.textContent"), 'Zonnetjes: 0 / 6');
    await evaluate("tab3Btn.click()");
    assert.equal(await evaluate("starLabel.textContent"), 'Toversterren: 0 / 6');
    await evaluate("tab2Btn.click()");
    assert.equal(await evaluate("crystalLabel.textContent"), 'Lichtkristallen: 0 / 6');
    assert.deepEqual(await evaluate("JSON.parse(localStorage.getItem(STORAGE_KEY))"), []);
    assert.deepEqual(exceptions, []);
    console.log('Reading app: chapters, controls, rewards, saved progress, navigation and mobile layout passed.');
  } finally {
    if (ws) ws.close();
    if (chrome.exitCode === null && chrome.signalCode === null && !spawnError) {
      chrome.kill('SIGTERM');
      await new Promise(resolve => chrome.once('exit', resolve));
    }
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
