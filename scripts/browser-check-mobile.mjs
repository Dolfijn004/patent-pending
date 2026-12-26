import {
  addPlayersAndStart,
  beginTurn,
  check,
  connectMock,
  drawRobot,
  expectListFits,
  expectNoOverflow,
  installPollinationsMock,
  pngSize,
  screenshot,
  submitEntry,
  waitForVerdict,
  watchPage,
} from './browser-check-lib.mjs';

/** Flow 3 + 4: the 16:9 showcase verdict and the 390 px mobile pass. */
export async function runShowcaseAndMobile(browser, baseUrl) {
    // ── Flow 3: two-player verdict screenshot (1600x900) ───────────────────
    console.log('\n[3] Two-player sketch verdict for the 16:9 screenshot');
    const shotContext = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
    const shotMock = await installPollinationsMock(shotContext);
    const shotPage = await shotContext.newPage();
    const shotErrors = watchPage(shotPage);
    await shotPage.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await shotPage.waitForSelector('polli-connect button', { timeout: 20000 });
    await connectMock(shotPage);
    await addPlayersAndStart(shotPage, ['Mira', 'Sam']);
    await beginTurn(shotPage, 'Mira');
    await drawRobot(shotPage, 0);
    await submitEntry(shotPage);
    await beginTurn(shotPage, 'Sam');
    await drawRobot(shotPage, 1);
    await submitEntry(shotPage);
    await waitForVerdict(shotPage);
    const shotFile = await screenshot(shotPage, '08-screenshot-2p-verdict.png');
    const size = pngSize(shotFile);
    check('showcase screenshot is 1600x900 (16:9)', size?.width === 1600 && size?.height === 900, JSON.stringify(size));
    check('showcase verdict shows Mira 81 and Sam 50', 
      (await shotPage.getByTestId('score-p1').innerText()).startsWith('81') &&
        (await shotPage.getByTestId('score-p2').innerText()).startsWith('50'));
    check('showcase flow had no mock problems', shotMock.problems.length === 0, shotMock.problems.join('; '));
    check('showcase flow had no page errors', shotErrors.length === 0, shotErrors.join(' | '));
    await shotContext.close();

    // ── Flow 4: mobile 390px ────────────────────────────────────────────────
    console.log('\n[4] Mobile (390x844) lobby, sketch, verdict');
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1,
      hasTouch: true,
      isMobile: true,
    });
    const mobileMock = await installPollinationsMock(mobileContext);
    const mobile = await mobileContext.newPage();
    const mobileErrors = watchPage(mobile);
    await mobile.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await mobile.waitForSelector('.hero-title', { timeout: 20000 });
    await mobile.waitForSelector('polli-connect button', { timeout: 20000 });
    await expectNoOverflow(mobile, 'mobile lobby');
    await expectListFits(mobile, 'lobby sketch and pitch list', '.round-strip');
    await screenshot(mobile, '05-mobile-lobby.png');
    await connectMock(mobile);
    await addPlayersAndStart(mobile, ['Mira', 'Sam']);
    await expectNoOverflow(mobile, 'mobile handoff');
    await beginTurn(mobile, 'Mira');
    await expectNoOverflow(mobile, 'mobile sketch editor');
    await expectListFits(mobile, 'sketch editor round list', '.round-track');
    const mobileCanvas = await mobile.locator('[data-testid="draw-canvas"]').boundingBox();
    check('mobile canvas fits the viewport width', Boolean(mobileCanvas && mobileCanvas.width <= 390 && mobileCanvas.width > 250), JSON.stringify(mobileCanvas));
    check('mobile toolbar shows all eight tools', (await mobile.locator('.tool-tool').count()) === 8);
    const touchToolBox = await mobile.getByTestId('tool-brush').boundingBox();
    check('mobile tool buttons have touch-sized targets', Boolean(touchToolBox && touchToolBox.height >= 40 && touchToolBox.width >= 40), JSON.stringify(touchToolBox));

    // Custom colour menu on a phone: fits the 390px screen and applies presets.
    const mobileMenuButton = mobile.getByRole('button', { name: 'Custom colour', exact: true });
    const mobileColourMenu = mobile.getByRole('dialog', { name: 'Custom colour' });
    await mobileMenuButton.click();
    await mobileColourMenu.waitFor({ state: 'visible' });
    const mobileMenuBox = await mobileColourMenu.boundingBox();
    check(
      'mobile colour menu fits inside the 390px screen',
      Boolean(
        mobileMenuBox &&
          mobileMenuBox.x >= 0 &&
          mobileMenuBox.x + mobileMenuBox.width <= 390 &&
          mobileMenuBox.y >= 0 &&
          mobileMenuBox.y + mobileMenuBox.height <= 844,
      ),
      JSON.stringify(mobileMenuBox),
    );
    await mobile.getByRole('button', { name: 'Preset: Rose', exact: true }).click();
    check(
      'mobile preset fills the primary colour well and closes the menu',
      (await mobileColourMenu.count()) === 0 &&
        (await mobile
          .getByTestId('primary-colour')
          .evaluate((el) => el.style.getPropertyValue('--swatch').trim().toLowerCase())) === '#ff4d6d',
    );
    await mobileMenuButton.click();
    await mobileColourMenu.waitFor({ state: 'visible' });
    check(
      'mobile recent row shows the chosen preset',
      (await mobile.getByRole('button', { name: 'Recent colour #ff4d6d', exact: true }).count()) === 1,
    );
    await screenshot(mobile, '10-mobile-colour-menu.png');
    await mobile.keyboard.press('Escape');
    check('mobile colour menu closes with Escape', (await mobileColourMenu.count()) === 0);
    const touchCanvas = await mobile.locator('[data-testid="draw-canvas"]').boundingBox();
    await mobile.locator('[data-testid="draw-canvas"]').scrollIntoViewIfNeeded();
    await mobile.waitForTimeout(120);
    const touchBox = await mobile.locator('[data-testid="draw-canvas"]').boundingBox();
    if (touchCanvas && touchBox) {
      const cdp = await mobileContext.newCDPSession(mobile);
      const tx0 = touchBox.x + touchBox.width * 0.25;
      const ty0 = touchBox.y + touchBox.height * 0.4;
      const tx1 = touchBox.x + touchBox.width * 0.6;
      const ty1 = touchBox.y + touchBox.height * 0.6;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: tx0, y: ty0, id: 1 }] });
      for (let step = 1; step <= 6; step += 1) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: tx0 + ((tx1 - tx0) * step) / 6, y: ty0 + ((ty1 - ty0) * step) / 6, id: 1 }],
        });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      check('touch drawing unlocks submit on mobile', !(await mobile.getByTestId('submit-entry').isDisabled()));
      await mobile.getByRole('button', { name: 'Undo', exact: true }).click();
      check('a touch stroke can be undone', await mobile.getByTestId('submit-entry').isDisabled());
      await cdp.detach();
    } else {
      check('touch drawing unlocks submit on mobile', false, 'canvas not visible');
    }
    await drawRobot(mobile, 0);
    await screenshot(mobile, '06-mobile-sketch.png');
    await submitEntry(mobile);
    await beginTurn(mobile, 'Sam');
    await drawRobot(mobile, 1);
    mobileMock.policyNextChat = true;
    await submitEntry(mobile);
    await mobile.waitForSelector('[data-testid="judging-error"]', { timeout: 10000 });
    await expectNoOverflow(mobile, 'mobile safety refusal');
    await expectListFits(mobile, 'safety refusal edit list', '.entry-edit-list');
    check(
      'mobile safety refusal offers an edit button per entry',
      (await mobile.locator('[data-testid^="edit-entry-"]').count()) === 2 &&
        (await mobile.getByTestId('edit-entry-p1').innerText()).trim() === "Change Mira's drawing",
      await mobile.locator('.entry-edit-list').innerText().catch(() => 'no edit list'),
    );
    await mobile.getByTestId('edit-entry-p1').click();
    await mobile.waitForSelector('[data-testid="handoff"]');
    await beginTurn(mobile, 'Mira');
    check(
      'mobile sketch edit reloads the existing drawing',
      !(await mobile.getByTestId('submit-entry').isDisabled()),
    );
    await drawRobot(mobile, 0);
    await submitEntry(mobile);
    await waitForVerdict(mobile);
    await expectNoOverflow(mobile, 'mobile verdict');
    check('mobile verdict shows both cards', (await mobile.locator('.verdict-card').count()) === 2);
    await screenshot(mobile, '07-mobile-verdict.png');
    await mobile.getByTestId('next-round').click();
    await mobile.waitForSelector('[data-testid="handoff"]');
    await beginTurn(mobile, 'Mira');
    await expectNoOverflow(mobile, 'mobile pitch editor');
    await expectListFits(mobile, 'pitch editor round list', '.round-track');
    await mobile.getByTestId('pitch-input').fill('The Monday Muffler: one squirt and Mondays go quiet.');
    await submitEntry(mobile);
    await beginTurn(mobile, 'Sam');
    await mobile.getByTestId('pitch-input').fill('Later-o-Matic: it presses snooze for the whole street.');
    await submitEntry(mobile);
    await waitForVerdict(mobile);
    await mobile.getByTestId('next-round').click();
    await mobile.waitForSelector('[data-testid="handoff"]');
    for (const name of ['Mira', 'Sam']) {
      await beginTurn(mobile, name);
      await drawRobot(mobile, name === 'Sam' ? 1 : 0);
      await submitEntry(mobile);
    }
    await waitForVerdict(mobile);
    await mobile.getByTestId('next-round').click();
    await mobile.waitForSelector('[data-testid="handoff"]');
    await beginTurn(mobile, 'Mira');
    await mobile.getByTestId('pitch-input').fill('Brew Later: a teapot that files your excuses for you.');
    await submitEntry(mobile);
    await beginTurn(mobile, 'Sam');
    await mobile.getByTestId('pitch-input').fill('Socktopus: eight socks that never need a partner.');
    await submitEntry(mobile);
    await waitForVerdict(mobile);
    await mobile.getByTestId('next-round').click();
    await mobile.waitForSelector('[data-testid="final"]');
    await expectNoOverflow(mobile, 'mobile final');
    check('mobile final shows both standings', (await mobile.locator('.standing-row').count()) === 2);
    check('mobile mock had no problems', mobileMock.problems.length === 0, mobileMock.problems.join('; '));
    check('mobile had no page errors', mobileErrors.length === 0, mobileErrors.join(' | '));
    await mobileContext.close();
}
