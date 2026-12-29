import { soundEngine } from '../../audio/soundEngine';
import { AvatarEngine, type AvatarAppearance } from '../../avatar/avatarRenderer';
import { evaluateAniprojSymbol, parseAniprojXml, type AnSymbol } from '../../avatar/aniproj';
import { ACTION_CLIPS, skinNumber } from '../../avatar/colors';
import { fetchAvatarInfo } from '../../net/avatarApi';
import { AssetCache } from '../../net/cache';
import { loadComicShop, uploadDiaryPhoto, writeDiary } from '../../net/gameApi';
import { resolveAssetUrl } from '../../net/urls';
import { decodePng } from '../../world/interior';
import { art, ask, errorText, tell } from '../dom';
import { bindHScrollStrip, hscrollChromeHtml } from '../hscroll';
import { guard } from './garden';
import { pagedGrid, type Screen, type ScreenHost } from './host';

const UI = '/ui_assets/UIImage_hd/';
/** The picture's side in px [S] `NaDiaryComicView::SaveComicLayerToPNG` 0x1e1e9cc. */
const SIDE = 640;

interface Scene {
  symbols: Map<string, AnSymbol>;
  pictures: Map<string, HTMLImageElement>;
}

/** Avatar Pic (`Diary2Comic.plist`): the own avatar in a scenery and a pose. `done` gets the finished picture. */
export function avatarPicScreen(done: (picture: Blob, host: ScreenHost) => Promise<void>): Screen {
  let frame = 0;
  let closed = false;
  return {
    title: 'Avatar Pic',
    bare: true,
    hide() {
      closed = true;
      cancelAnimationFrame(frame);
    },
    async draw(body, host) {
      closed = false;
      const cdn = host.game.cdnHost();
      const [shop, me] = await Promise.all([loadComicShop(), fetchAvatarInfo(host.game.aid())]);
      if (closed) return;
      const animal = me.gender === 'ANIMAL';
      const look: AvatarAppearance = {
        animal,
        skin: skinNumber(me.skin),
        items: me.items.map((it) => ({ code: it.cd, dyes: it.colorAndTransparencies })),
      };
      const avatars = new AvatarEngine();
      avatars.setCdnHost(cdn);
      const cache = new AssetCache(48);
      const file = (path: string, name: string) => cache.fetchBuffer(resolveAssetUrl(`/${path}/${name}`, cdn));

      body.innerHTML = `
        <section class="lp-comic" role="dialog" aria-label="Avatar Pic">
          <header><button type="button" data-x aria-label="Close">${art(`${UI}btn_close01_black.png`)}</button><h2>Avatar Pic</h2><button type="button" data-done disabled>Done</button></header>
          <div class="lp-comic-view"><canvas width="${SIDE}" height="${SIDE}"></canvas></div>
          <div class="lp-comic-list-wrap" data-list-wrap="scene"><div class="lp-comic-list" data-list="scene"></div>${hscrollChromeHtml('Scenery')}</div>
          <div class="lp-comic-list-wrap" data-list-wrap="pose" hidden><div class="lp-comic-list" data-list="pose"></div>${hscrollChromeHtml('Actions')}</div>
          <nav><button type="button" data-tab="scene" aria-pressed="true"><i style="--ic:url('${UI}comic_ic_bg.png');--on:url('${UI}comic_ic_bg_selected.png')"></i>Scenery</button><button type="button" data-tab="pose" aria-pressed="false"><i style="--ic:url('${UI}comic_ic_action.png');--on:url('${UI}comic_ic_action_selected.png')"></i>Action</button></nav>
        </section>`;
      const canvas = body.querySelector('canvas')!;
      const ctx = canvas.getContext('2d')!;
      const doneButton = body.querySelector<HTMLButtonElement>('[data-done]')!;
      let scene: Scene | null = null;
      let wanted = 0;
      let chosen = 0;
      let busy = false;
      let poseAt = performance.now();

      const paint = (now: number): void => {
        if (closed) return;
        frame = requestAnimationFrame(paint);
        ctx.clearRect(0, 0, SIDE, SIDE);
        if (!scene) return;
        let whole = false;
        for (const d of evaluateAniprojSymbol(scene.symbols, 'comicscene', 0)) {
          ctx.save();
          ctx.translate(SIDE / 2, SIDE / 2);
          ctx.transform(d.m[0], d.m[3], d.m[1], d.m[4], d.m[2], d.m[5]);
          const name = d.imageName.split(/[\\/]/).pop()!;
          const img = scene.pictures.get(name);
          if (name === 'myavatar.png') {
            avatars.setAppearance({ ...look, facingRight: false, animationStart: poseAt });
            whole = avatars.draw(ctx, now, 0, 0, 1);
          } else if (img) ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
          ctx.restore();
        }
        doneButton.disabled = busy || !whole;
      };

      const mark = (list: string, el: HTMLElement) =>
        body.querySelectorAll(`[data-list="${list}"] button`).forEach((b) => b.setAttribute('aria-pressed', String(b === el)));
      const chooseScene = guard(async () => {
        const at = ++wanted;
        const { path } = shop.frames[chosen];
        const symbols = parseAniprojXml(new TextDecoder().decode(await file(path, 'animation.aniproj')));
        const names = new Set(evaluateAniprojSymbol(symbols, 'comicscene', 0).map((d) => d.imageName.split(/[\\/]/).pop()!));
        names.delete('myavatar.png');
        const pictures = new Map(await Promise.all([...names].map(async (n) => [n, await decodePng(await file(path, n))] as const)));
        if (at === wanted) scene = { symbols, pictures }; // the last one tapped, not the last one loaded
      });
      const [scenesWrap, posesWrap] = ['scene', 'pose'].map((n) => body.querySelector<HTMLElement>(`[data-list-wrap="${n}"]`)!);
      const [scenes, poses] = ['scene', 'pose'].map((n) => body.querySelector<HTMLElement>(`[data-list="${n}"]`)!);
      // [S] `NaDiaryComicView::InitBGSceneTable` 0x1da5408 & `InitAvatarActionTable` 0x1da5240: `SetVisibleScrollBar(true)`.
      const syncScenes = bindHScrollStrip(scenesWrap, scenes);
      const syncPoses = bindHScrollStrip(posesWrap, poses);
      pagedGrid(
        scenes,
        shop.frames,
        (f) => `<button type="button" aria-label="Scenery ${shop.frames.indexOf(f) + 1}" aria-pressed="${f === shop.frames[0]}">${art(resolveAssetUrl(`/${f.path}/thumbnail.png`, cdn))}</button>`,
        (f, el) => {
          chosen = shop.frames.indexOf(f);
          mark('scene', el);
          chooseScene();
        },
        'Empty',
        syncScenes,
      );
      const sex = animal ? 'a' : me.gender === 'MALE' ? 'm' : 'f';
      const strike = (id: number) => {
        look.animation = ACTION_CLIPS[id] ?? 'idle';
        poseAt = performance.now();
      };
      pagedGrid(
        poses,
        shop.poses,
        (id) => `<button type="button" aria-label="Action ${shop.poses.indexOf(id) + 1}" aria-pressed="${id === shop.poses[0]}">${art(`${UI}action_comic_${sex}${id}.png`)}</button>`,
        (id, el) => {
          strike(id);
          mark('pose', el);
        },
        'Empty',
        syncPoses,
      );
      if (shop.frames.length) chooseScene();
      if (shop.poses.length) strike(shop.poses[0]);
      frame = requestAnimationFrame(paint);

      body.querySelectorAll<HTMLElement>('[data-tab]').forEach((tab) =>
        tab.addEventListener('click', () => {
          body.querySelectorAll<HTMLElement>('[data-tab]').forEach((t) => t.setAttribute('aria-pressed', String(t === tab)));
          const onScene = tab.dataset.tab === 'scene';
          scenesWrap.hidden = !onScene;
          posesWrap.hidden = onScene;
          requestAnimationFrame(onScene ? syncScenes : syncPoses);
        }),
      );
      body.querySelector('[data-x]')!.addEventListener('click', async () => {
        if (await ask('Close without saving avatar pic?')) host.back();
      });
      doneButton.addEventListener('click', async () => {
        busy = true;
        doneButton.disabled = true;
        try {
          // The picture is taken now, and the canvas plays on while it is sent.
          const picture = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/png'));
          if (!picture) throw new Error('');
          soundEngine.playSfx('save');
          await done(picture, host);
        } catch (err) {
          await tell(errorText(err));
        }
        busy = false;
      });
    },
  };
}

/** Straight into the Diary [S] `NaDiaryComicView::UploadToDiary` 0x1e96a08; `look` opens it. */
export const picToDiary = (look: () => void): Screen =>
  avatarPicScreen(async (picture, host) => {
    const aid = host.game.aid();
    await writeDiary(aid, '', await uploadDiaryPhoto(aid, picture));
    host.close();
    if (await ask('Avatar pic uploaded to diary. \nCheck out the new photo in your diary now?')) look();
  });
