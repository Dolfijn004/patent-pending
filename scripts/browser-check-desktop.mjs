import {
  addPlayersAndStart,
  beginTurn,
  canvasBox,
  canvasPixel,
  check,
  clickCanvasAt,
  connectMock,
  dragOnCanvas,
  drawRobot,
  installPollinationsMock,
  isPressed,
  PITCH_MODEL,
  screenshot,
  SKETCH_MODEL,
  stroke,
  submitEntry,
  waitForVerdict,
  watchPage,
} from './browser-check-lib.mjs';

/** Flow 1 + 2: lobby, sign-in and a full four-round game with three players. */
export async function runDesktopFlow(browser, baseUrl) {
    // ── Flow 1 + 2: lobby, sign-in, full 4-round game with 3 players ────────
    console.log('\n[1] Load the lobby');
    const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
    const mock = await installPollinationsMock(context);
    const page = await context.newPage();
    const consoleErrors = watchPage(page);

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.hero-title', { timeout: 20000 });
    check('page title names Patent Pending', (await page.title()).includes('Patent Pending'));
    check('hero renders the pitch', (await page.locator('.hero-title').innerText()).toLowerCase().includes('daft'));
    await page.waitForSelector('polli-connect button', { timeout: 20000 });
    check('polli-connect widget renders a sign-in button', (await page.locator('polli-connect button').count()) >= 1);
    const badge = await page.locator('.made-with').evaluate((el) => ({
      href: el.getAttribute('href'),
      src: el.querySelector('img')?.getAttribute('src'),
      alt: el.querySelector('img')?.getAttribute('alt'),
    }));
    check(
      'footer shows the Made with pollinations.ai badge linked to pollinations.ai',
      badge.href?.includes('pollinations.ai') && badge.src?.includes('badge-made-with.svg') && badge.alt === 'Made with pollinations.ai',
      JSON.stringify(badge),
    );
    await page.waitForFunction(() => document.querySelectorAll('.player-row').length === 2);
    check('model list was requested from Pollinations', mock.modelsRequests >= 1, String(mock.modelsRequests));
    check('cost estimate shows a dollar amount', (await page.getByTestId('cost-estimate').innerText()).includes('$'));
    await screenshot(page, '01-lobby.png');

    console.log('\n[1b] Cancelled sign-in note');
    await page.goto(`${baseUrl}?error=access_denied&state=cancelled-by-user`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.connect-status', { timeout: 10000 });
    check(
      'a cancelled sign-in shows a friendly note',
      (await page.locator('.connect-status').innerText()).toLowerCase().includes('cancelled'),
    );
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('polli-connect button', { timeout: 20000 });

    console.log('\n[1c] Player names, sign-in gate and connection');
    await page.getByTestId('player-name-0').fill('Mira');
    await page.getByTestId('player-name-1').fill('mira');
    await page.getByTestId('start-game').click();
    check('duplicate names are caught', (await page.getByTestId('name-error').innerText()).includes('both called'));
    await page.getByTestId('player-name-1').fill('Sam');
    await page.getByTestId('add-player').click();
    await page.getByTestId('player-name-2').fill('Jo');
    await page.getByTestId('start-game').click();
    await page.waitForSelector('[data-testid="connect-hint"]');
    check('starting without sign-in asks to connect instead', (await page.locator('[data-testid="handoff"]').count()) === 0);
    await connectMock(page);
    check(
      'connection status appears after sign-in',
      (await page.locator('.pill-live').innerText()).toLowerCase().includes('jury funded'),
    );
    await page.getByTestId('start-game').click();
    await page.waitForSelector('[data-testid="handoff"]');
    check('handoff shows the first player', (await page.locator('.handoff-title').innerText()).includes('Mira'));

    console.log('\n[2] Round 1: sketch');
    await beginTurn(page, 'Mira');
    check('sketch brief is labelled', (await page.locator('.kind-tag').innerText()).toLowerCase().includes('sketch'));
    check('submit is disabled while the sheet is blank', await page.getByTestId('submit-entry').isDisabled());
    const firstBox = await canvasBox(page);
    await stroke(page, [
      [firstBox.x + 120, firstBox.y + 120],
      [firstBox.x + 240, firstBox.y + 170],
    ]);
    check('submit unlocks after drawing', !(await page.getByTestId('submit-entry').isDisabled()));
    await page.getByRole('button', { name: 'Undo' }).click();
    check('undo removes the last stroke and locks submit again', await page.getByTestId('submit-entry').isDisabled());
    await stroke(page, [
      [firstBox.x + 140, firstBox.y + 140],
      [firstBox.x + 260, firstBox.y + 190],
    ]);
    await page.getByRole('button', { name: 'Clear' }).click();
    check('clear empties the sheet', await page.getByTestId('submit-entry').isDisabled());

    console.log('\n[2a] Drawing toolbar, shapes, fill, redo and shortcuts');
    check(
      'tool buttons show their shortcut in the tooltip',
      (await page.getByRole('button', { name: 'Rectangle', exact: true }).getAttribute('title')).includes('(R)') &&
        (await page.getByRole('button', { name: 'Fill bucket', exact: true }).getAttribute('title')).includes('(F)') &&
        (await page.getByRole('button', { name: 'Circle', exact: true }).getAttribute('title')).includes('(C)') &&
        (await page.getByRole('button', { name: 'Eyedropper', exact: true }).getAttribute('title')).includes('(I)') &&
        (await page.getByRole('button', { name: 'Undo', exact: true }).getAttribute('title')).includes('Ctrl+Z') &&
        (await page.getByRole('button', { name: 'Redo', exact: true }).getAttribute('title')).includes('Ctrl+Y') &&
        (await page.getByRole('button', { name: 'Clear', exact: true }).getAttribute('title')).includes('Shift+C') &&
        (await page.getByRole('button', { name: 'Swap colours', exact: true }).getAttribute('title')).includes('(S)'),
    );
    const toolKeys = [
      ['b', 'Brush'],
      ['e', 'Eraser'],
      ['f', 'Fill bucket'],
      ['l', 'Line'],
      ['r', 'Rectangle'],
      ['c', 'Circle'],
      ['t', 'Triangle'],
      ['i', 'Eyedropper'],
    ];
    const wrongTools = [];
    for (const [key, label] of toolKeys) {
      await page.keyboard.press(key);
      if (!(await isPressed(page, label))) wrongTools.push(`${key} should pick ${label}`);
    }
    check('letter shortcuts pick every drawing tool', wrongTools.length === 0, wrongTools.join('; '));

    // Solid shapes, filled in the chosen colour, with undo and both redo keys.
    await page.keyboard.press('b');
    await page.keyboard.press('Shift+F');
    check('Shift+F switches shapes to solid', await isPressed(page, 'Solid shapes'));
    await page.getByRole('button', { name: 'Pen colour: Mustard', exact: true }).click();
    await page.keyboard.press('r');
    await dragOnCanvas(page, 0.06, 0.12, 0.22, 0.34);
    check('solid rectangle fills with the chosen colour', (await canvasPixel(page, 0.14, 0.23)) === '#e09b1f');
    await page.keyboard.press('Control+z');
    check('Ctrl+Z undoes the filled rectangle', (await canvasPixel(page, 0.14, 0.23)) === '#fffcf4');
    await page.keyboard.press('Control+Shift+z');
    check('Ctrl+Shift+Z redoes the filled rectangle', (await canvasPixel(page, 0.14, 0.23)) === '#e09b1f');

    await page.getByRole('button', { name: 'Pen colour: Teal', exact: true }).click();
    await page.keyboard.press('c');
    await dragOnCanvas(page, 0.27, 0.12, 0.43, 0.34);
    check('solid circle fills with Teal', (await canvasPixel(page, 0.35, 0.23)) === '#1e7a6d');
    await page.keyboard.press('Control+z');
    check('undo removes the circle', (await canvasPixel(page, 0.35, 0.23)) === '#fffcf4');
    await page.keyboard.press('Control+y');
    check('Ctrl+Y redoes the circle', (await canvasPixel(page, 0.35, 0.23)) === '#1e7a6d');

    await page.getByRole('button', { name: 'Pen colour: Plum', exact: true }).click();
    await page.keyboard.press('t');
    await dragOnCanvas(page, 0.46, 0.12, 0.60, 0.34);
    check('solid triangle fills with Plum', (await canvasPixel(page, 0.53, 0.28)) === '#7a3e8f');

    // Outline line with the bold brush size.
    await page.keyboard.press('Shift+F');
    check('Shift+F switches shapes back to outline', await isPressed(page, 'Outline shapes'));
    await page.getByRole('button', { name: 'Pen colour: Blueprint blue', exact: true }).click();
    await page.getByRole('button', { name: 'Bold brush', exact: true }).click();
    await page.keyboard.press('l');
    await dragOnCanvas(page, 0.06, 0.42, 0.58, 0.42);
    check('line uses the chosen colour and brush size', (await canvasPixel(page, 0.32, 0.42)) === '#21408f');

    // Fill bucket inside an outlined rectangle, then check it does not leak.
    await page.getByRole('button', { name: 'Pen colour: Ink', exact: true }).click();
    await page.keyboard.press('r');
    await dragOnCanvas(page, 0.06, 0.52, 0.24, 0.82);
    await page.keyboard.press('f');
    check('key F selects the fill bucket', await isPressed(page, 'Fill bucket'));
    await page.getByRole('button', { name: 'Pen colour: Stamp red', exact: true }).click();
    await clickCanvasAt(page, 0.15, 0.67);
    check('fill bucket fills inside a closed outline', (await canvasPixel(page, 0.15, 0.67)) === '#d6492b');
    check('fill bucket does not leak outside the outline', (await canvasPixel(page, 0.02, 0.67)) === '#fffcf4');

    // Eyedropper picks a pixel colour and returns to the brush.
    await page.getByRole('button', { name: 'Pen colour: Blueprint blue', exact: true }).click();
    await page.keyboard.press('i');
    await clickCanvasAt(page, 0.35, 0.23);
    check(
      'eyedropper picks the colour under the pointer and returns to brush',
      (await isPressed(page, 'Pen colour: Teal')) && (await isPressed(page, 'Brush')),
    );

    // Two colours and S to swap them.
    await page.getByRole('button', { name: 'Secondary colour', exact: true }).click();
    await page.getByRole('button', { name: 'Pen colour: Plum', exact: true }).click();
    await page.getByRole('button', { name: 'Primary colour', exact: true }).click();
    await page.keyboard.press('s');
    check('S swaps the primary colour with the secondary colour', await isPressed(page, 'Pen colour: Plum'));
    await page.keyboard.press('s');
    check('S swaps the colours back', await isPressed(page, 'Pen colour: Teal'));

    // Custom colour menu: opens under its button without moving the page.
    const beforeMenuBox = await canvasBox(page);
    const menuButton = page.getByRole('button', { name: 'Custom colour', exact: true });
    const colourMenu = page.getByRole('dialog', { name: 'Custom colour' });
    const primarySwatch = () =>
      page.getByTestId('primary-colour').evaluate((el) => el.style.getPropertyValue('--swatch').trim().toLowerCase());
    const recentSwatches = () =>
      page.locator('.colour-recent .swatch').evaluateAll((buttons) =>
        buttons.map((el) => el.style.getPropertyValue('--swatch').trim().toLowerCase()),
      );
    await menuButton.click();
    await colourMenu.waitFor({ state: 'visible' });
    check(
      'custom colour button opens the colour menu',
      (await colourMenu.count()) === 1 && (await menuButton.getAttribute('aria-expanded')) === 'true',
    );
    const afterMenuBox = await canvasBox(page);
    check(
      'opening the colour menu does not move the page',
      Math.abs(afterMenuBox.y - beforeMenuBox.y) < 1 && Math.abs(afterMenuBox.x - beforeMenuBox.x) < 1,
      `${beforeMenuBox.x},${beforeMenuBox.y} -> ${afterMenuBox.x},${afterMenuBox.y}`,
    );
    const menuBox = await colourMenu.boundingBox();
    const buttonBox = await menuButton.boundingBox();
    const viewWidth = await page.evaluate(() => window.innerWidth);
    check(
      'colour menu opens under its button inside the viewport',
      Boolean(
        menuBox &&
          buttonBox &&
          menuBox.y >= buttonBox.y + buttonBox.height - 1 &&
          menuBox.x >= 0 &&
          menuBox.x + menuBox.width <= viewWidth,
      ),
      JSON.stringify({ menuBox, buttonBox }),
    );
    check('colour menu starts with an empty recent row', (await page.getByTestId('colour-empty').count()) === 1);

    // Preset applies at once, closes the menu, and lands in Recent.
    await page.getByRole('button', { name: 'Preset: Sunset', exact: true }).click();
    check('preset choice closes the colour menu', (await colourMenu.count()) === 0);
    const primaryAfterPreset = await primarySwatch();
    check('preset choice fills the primary colour well', primaryAfterPreset === '#ff6b35', primaryAfterPreset);
    // A preset applies as the drawing colour at once, with no Swap.
    await page.getByRole('button', { name: 'Bold brush', exact: true }).click();
    await dragOnCanvas(page, 0.72, 0.1, 0.92, 0.1);
    check(
      'a preset becomes the drawing colour at once without Swap',
      (await canvasPixel(page, 0.82, 0.1)) === '#ff6b35',
      await canvasPixel(page, 0.82, 0.1),
    );
    await menuButton.click();
    await colourMenu.waitFor({ state: 'visible' });
    check(
      'a chosen preset shows up in the recent row',
      (await page.getByRole('button', { name: 'Recent colour #ff6b35', exact: true }).count()) === 1,
    );

    // Custom colour from the wheel: click hue/saturation, change brightness, then use it.
    const colourWheel = page.getByTestId('colour-wheel');
    const colourWheelBox = await colourWheel.boundingBox();
    if (!colourWheelBox) throw new Error('colour wheel is not visible');
    await page.mouse.click(
      colourWheelBox.x + colourWheelBox.width * 0.96,
      colourWheelBox.y + colourWheelBox.height * 0.5,
    );
    const wheelPreview = (await page.getByTestId('colour-preview').innerText()).trim();
    check(
      'clicking the colour wheel updates the preview hex',
      /^#[0-9a-f]{6}$/.test(wheelPreview) && wheelPreview !== '#ff6b35',
      wheelPreview,
    );
    const brightness = page.getByRole('slider', { name: 'Brightness' });
    await brightness.focus();
    for (let i = 0; i < 5; i += 1) await page.keyboard.press('ArrowLeft');
    const dimPreview = (await page.getByTestId('colour-preview').innerText()).trim();
    check(
      'brightness slider changes the preview colour',
      dimPreview !== wheelPreview && /^#[0-9a-f]{6}$/.test(dimPreview),
      `${wheelPreview} -> ${dimPreview}`,
    );
    await page.getByTestId('colour-use').click();
    check('Use colour closes the colour menu', (await colourMenu.count()) === 0);
    const primaryAfterWheel = await primarySwatch();
    check(
      'Use colour fills the primary colour well with the wheel colour',
      primaryAfterWheel === dimPreview,
      `${primaryAfterWheel} vs ${dimPreview}`,
    );
    // Use colour applies as the drawing colour at once, with no Swap.
    await dragOnCanvas(page, 0.72, 0.2, 0.92, 0.2);
    check(
      'Use colour becomes the drawing colour at once without Swap',
      (await canvasPixel(page, 0.82, 0.2)) === dimPreview,
      `${await canvasPixel(page, 0.82, 0.2)} vs ${dimPreview}`,
    );
    await menuButton.click();
    await colourMenu.waitFor({ state: 'visible' });
    const recentOrder = await recentSwatches();
    check(
      'the custom colour is first in Recent, ahead of the preset',
      recentOrder[0] === dimPreview && recentOrder[1] === '#ff6b35' && recentOrder.length === 2,
      recentOrder.join(','),
    );
    await screenshot(page, '09-colour-menu.png');

    // Picking a preset again moves it to the front without duplicates.
    await page.getByRole('button', { name: 'Preset: Sunset', exact: true }).click();
    await menuButton.click();
    await colourMenu.waitFor({ state: 'visible' });
    const noDupe = await recentSwatches();
    check(
      'recent colours stay unique and newest first',
      noDupe.length === 2 && noDupe[0] === '#ff6b35' && noDupe[1] === dimPreview,
      noDupe.join(','),
    );
    await page.getByRole('button', { name: 'Recent colour #ff6b35', exact: true }).click();
    check(
      'recent colour choice closes the menu and fills the primary well',
      (await colourMenu.count()) === 0 && (await primarySwatch()) === '#ff6b35',
    );

    // Escape closes the menu.
    await menuButton.click();
    await colourMenu.waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    check('Escape closes the colour menu', (await colourMenu.count()) === 0);

    // A click outside closes the menu and leaves the colour alone.
    const primaryBeforeOutside = await primarySwatch();
    await menuButton.click();
    await colourMenu.waitFor({ state: 'visible' });
    await page.mouse.click(4, 4);
    check(
      'a click outside closes the colour menu',
      (await colourMenu.count()) === 0 && (await primarySwatch()) === primaryBeforeOutside,
    );

    // Pick the wheel colour again from Recent, then draw a dot with it.
    await menuButton.click();
    await colourMenu.waitFor({ state: 'visible' });
    await page.getByRole('button', { name: `Recent colour ${dimPreview}`, exact: true }).click();
    await page.getByRole('button', { name: 'Bold brush', exact: true }).click();
    await clickCanvasAt(page, 0.75, 0.75);
    check('custom wheel colour sets the ink colour and draws', (await canvasPixel(page, 0.75, 0.75)) === dimPreview);

    // Editing Colour 2 with the menu still applies the colour at once: the two
    // wells trade places as if Swap was pressed right after picking.
    const secondarySwatch = () =>
      page.getByTestId('secondary-colour').evaluate((el) => el.style.getPropertyValue('--swatch').trim().toLowerCase());
    await page.getByRole('button', { name: 'Secondary colour', exact: true }).click();
    await menuButton.click();
    await colourMenu.waitFor({ state: 'visible' });
    const wheelBox2 = await colourWheel.boundingBox();
    if (!wheelBox2) throw new Error('colour wheel is not visible');
    await page.mouse.click(
      wheelBox2.x + wheelBox2.width * 0.05,
      wheelBox2.y + wheelBox2.height * 0.25,
    );
    const secondPreview = (await page.getByTestId('colour-preview').innerText()).trim();
    await page.getByTestId('colour-use').click();
    check(
      'Use colour while Colour 2 is active fills the primary well and moves the old primary to Colour 2',
      (await colourMenu.count()) === 0 &&
        (await primarySwatch()) === secondPreview &&
        (await secondarySwatch()) === dimPreview &&
        (await isPressed(page, 'Primary colour')),
      `${secondPreview} | ${await primarySwatch()} / ${await secondarySwatch()}`,
    );
    await dragOnCanvas(page, 0.72, 0.3, 0.92, 0.3);
    check(
      'Use colour while Colour 2 is active draws with the new colour without Swap',
      (await canvasPixel(page, 0.82, 0.3)) === secondPreview,
      `${await canvasPixel(page, 0.82, 0.3)} vs ${secondPreview}`,
    );
    await page.getByRole('button', { name: 'Secondary colour', exact: true }).click();
    await menuButton.click();
    await colourMenu.waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Preset: Mint', exact: true }).click();
    check(
      'a preset picked while Colour 2 is active fills the primary well at once',
      (await colourMenu.count()) === 0 &&
        (await primarySwatch()) === '#06d6a0' &&
        (await secondarySwatch()) === secondPreview &&
        (await isPressed(page, 'Primary colour')),
      `${await primarySwatch()} / ${await secondarySwatch()}`,
    );
    await dragOnCanvas(page, 0.72, 0.4, 0.92, 0.4);
    check(
      'a preset picked while Colour 2 is active draws without Swap',
      (await canvasPixel(page, 0.82, 0.4)) === '#06d6a0',
      await canvasPixel(page, 0.82, 0.4),
    );

    // Brush size with [ ], ] and the mouse wheel.
    await page.getByRole('button', { name: 'Medium brush', exact: true }).click();
    await page.keyboard.press(']');
    check('] steps the brush size up', await isPressed(page, 'Bold brush'));
    await page.keyboard.press('[');
    check('[ steps the brush size down', await isPressed(page, 'Medium brush'));
    const wheelBox = await canvasBox(page);
    await page.mouse.move(wheelBox.x + wheelBox.width / 2, wheelBox.y + wheelBox.height * 0.9);
    await page.mouse.wheel(0, -120);
    check('mouse wheel up enlarges the brush', await isPressed(page, 'Bold brush'));
    await page.mouse.wheel(0, 120);
    check('mouse wheel down shrinks the brush', await isPressed(page, 'Medium brush'));

    // Shift+C clears; undo brings the whole drawing (shapes, fill, line) back.
    await page.keyboard.press('Shift+C');
    check(
      'Shift+C clears the sheet',
      (await page.getByTestId('submit-entry').isDisabled()) && (await canvasPixel(page, 0.14, 0.23)) === '#fffcf4',
    );
    await page.keyboard.press('Control+z');
    check(
      'undo brings the cleared drawing back, including the freehand shapes',
      !(await page.getByTestId('submit-entry').isDisabled()) &&
        (await canvasPixel(page, 0.14, 0.23)) === '#e09b1f' &&
        (await canvasPixel(page, 0.15, 0.67)) === '#d6492b',
    );
    await page.getByRole('button', { name: 'Pen colour: Ink', exact: true }).click();
    await page.getByRole('button', { name: 'Medium brush', exact: true }).click();

    await drawRobot(page, 0);
    check('the sheet has ink again after drawing', !(await page.getByTestId('submit-entry').isDisabled()));
    await page.getByRole('button', { name: 'Pen colour: Blueprint blue' }).click();
    await page.getByRole('button', { name: 'Medium brush' }).click();
    const again = await canvasBox(page);
    await stroke(page, [
      [again.x + again.width * 0.16, again.y + again.height * 0.82],
      [again.x + again.width * 0.84, again.y + again.height * 0.82],
    ]);
    await page.getByRole('button', { name: 'Eraser' }).click();
    await stroke(page, [
      [again.x + again.width * 0.5, again.y + again.height * 0.8],
      [again.x + again.width * 0.56, again.y + again.height * 0.84],
    ]);
    check(
      'eraser and colour tools are aria-pressed correctly',
      (await page.getByRole('button', { name: 'Eraser' }).getAttribute('aria-pressed')) === 'true' &&
        (await page.getByRole('button', { name: 'Pen colour: Blueprint blue' }).getAttribute('aria-pressed')) === 'false',
    );
    await page.getByRole('button', { name: 'Pen colour: Ink' }).click();
    await page.getByRole('button', { name: 'Bold brush' }).click();
    await screenshot(page, '02-sketch.png');
    await submitEntry(page);

    await beginTurn(page, 'Sam');
    await drawRobot(page, 1);
    await submitEntry(page);
    await beginTurn(page, 'Jo');
    await drawRobot(page, 0);
    await submitEntry(page);

    await page.waitForSelector('[data-testid="judging"]');
    check('judging screen appears after the last entry', (await page.locator('.judging-title').innerText()).includes('inspecting'));
    check('judging screen lists all three entries', (await page.locator('.jury-file li').count()) === 3);
    await waitForVerdict(page);
    check('sketch round made one batched vision call', mock.chatCalls.length === 1, String(mock.chatCalls.length));
    check('sketch round used the non-paid vision model', mock.chatCalls[0]?.body?.model === SKETCH_MODEL);
    check(
      'sketch request contained three valid JPEG drawings',
      mock.problems.length === 0,
      mock.problems.join('; '),
    );
    check('verdict shows three cards', (await page.locator('.verdict-card').count()) === 3);
    check('Mira scores 81 on round 1 (9*4 + 7*3 + 8*3)', (await page.getByTestId('score-p1').innerText()).startsWith('81'));
    check('Sam scores 50 on round 1', (await page.getByTestId('score-p2').innerText()).startsWith('50'));
    check('Jo scores 61 on round 1', (await page.getByTestId('score-p3').innerText()).startsWith('61'));
    check(
      'the AI reason is shown word for word',
      (await page.getByTestId('reason-p1').innerText()).includes('Bold outlines and a clear label'),
    );
    check('only the top scorer gets the round ribbon', (await page.locator('.verdict-card .ribbon').count()) === 1);
    check(
      'the ribbon sits on Mira (p1)',
      (await page.locator('[data-testid="verdict-card-p1"] .ribbon').count()) === 1,
    );
    check('verdict shows the round spend in dollars', (await page.locator('.verdict-foot .spend-note').innerText()).includes('$'));
    const drawnImage = await page.locator('.verdict-img').first().getAttribute('src');
    check('verdict shows the actual drawing', Boolean(drawnImage?.startsWith('data:image/jpeg;base64,')));
    await screenshot(page, '03-verdict.png');
    await page.getByTestId('next-round').click();
    await page.waitForSelector('[data-testid="handoff"]');
    check('round 2 handoff starts with Mira again', (await page.locator('.handoff-title').innerText()).includes('Mira'));
    check('round 2 is a pitch round', (await page.locator('.round-pip.is-current').innerText()).toLowerCase().includes('pitch'));

    console.log('\n[2b] Round 2: pitch, safety refusal, edit and retry');
    await beginTurn(page, 'Mira');
    await page.getByTestId('pitch-input').fill('Too short');
    await page.getByTestId('submit-entry').click();
    check(
      'a too-short pitch is refused with a hint',
      (await page.getByTestId('turn-note').innerText()).toLowerCase().includes('at least 12'),
    );
    await page.getByTestId('pitch-input').fill('The Monday Muffler: one squirt and Mondays go quiet.');
    await submitEntry(page);
    await beginTurn(page, 'Sam');
    await page.getByTestId('pitch-input').fill('Later-o-Matic: it presses snooze for the whole street.');
    await submitEntry(page);
    await beginTurn(page, 'Jo');
    await page.getByTestId('pitch-input').fill("Monday? Never heard of her. One spray and it's Friday.");
    mock.policyNextChat = true;
    await submitEntry(page);

    await page.waitForSelector('[data-testid="judging-error"]', { timeout: 10000 });
    const policyTitle = await page.locator('.judging-title').innerText();
    check('a safety refusal shows the safety filter message', policyTitle === 'Safety filter', policyTitle);
    check(
      'the safety message tells the player to change the entry',
      (await page.locator('.error-body').innerText()).toLowerCase().includes('change the entry'),
    );
    check(
      'a safety refusal offers an edit button for every entry',
      (await page.locator('[data-testid^="edit-entry-"]').count()) === 3 &&
        (await page.getByTestId('edit-entry-p1').innerText()).trim() === "Change Mira's pitch",
      await page.locator('.entry-edit-list').innerText().catch(() => 'no edit list'),
    );
    check(
      'a safety refusal keeps retry and quit',
      (await page.locator('.error-actions .btn').count()) === 2,
    );
    await page.getByTestId('edit-entry-p1').click();
    await page.waitForSelector('[data-testid="handoff"]');
    check(
      'editing a pitch entry keeps the round counter on round 2 pitch',
      (await page.locator('.round-pip.is-current .pip-num').innerText()).trim() === '2' &&
        (await page.locator('.round-pip.is-current').innerText()).toLowerCase().includes('pitch'),
    );
    await beginTurn(page, 'Mira');
    check(
      'the pitch editor opens with the existing pitch filled in',
      (await page.getByTestId('pitch-input').inputValue()) ===
        'The Monday Muffler: one squirt and Mondays go quiet.',
      await page.getByTestId('pitch-input').inputValue(),
    );
    await page.getByTestId('pitch-input').fill(
      'Monday Muffler Deluxe: one squirt and Mondays go quiet for good.',
    );
    await submitEntry(page);
    await waitForVerdict(page);
    check(
      'the edited pitch went to the jury',
      String(mock.chatCalls[2]?.body?.messages?.[1]?.content ?? '').includes('Monday Muffler Deluxe'),
    );
    check(
      'the verdict shows the edited pitch and the other pitches are untouched',
      (await page.locator('.verdict-pitch').allInnerTexts()).some((text) => text.includes('Monday Muffler Deluxe')) &&
        (await page.locator('.verdict-pitch').allInnerTexts()).some((text) => text.includes('Later-o-Matic')) &&
        (await page.locator('.verdict-pitch').allInnerTexts()).some((text) => text.includes('Monday? Never heard')),
    );
    check('pitch rounds use the text model', mock.chatCalls[2]?.body?.model === PITCH_MODEL);
    check('round 2 pitch scores: Mira 83, Sam 73, Jo 63', 
      (await page.getByTestId('score-p1').innerText()).startsWith('83') &&
        (await page.getByTestId('score-p2').innerText()).startsWith('73') &&
        (await page.getByTestId('score-p3').innerText()).startsWith('63'));
    check(
      'the typed pitch is shown in the verdict',
      (await page.locator('.verdict-pitch').allInnerTexts()).some((text) => text.includes('Monday Muffler')),
    );
    check('fenced jury JSON was parsed', mock.problems.length === 0, mock.problems.join('; '));
    await page.getByTestId('next-round').click();
    await page.waitForSelector('[data-testid="handoff"]');

    console.log('\n[2c] Round 3: sketch with a safety refusal and drawing edit');
    for (const name of ['Mira', 'Sam', 'Jo']) {
      await beginTurn(page, name);
      await drawRobot(page, name === 'Sam' ? 1 : 0);
      if (name === 'Jo') mock.policyNextChat = true;
      await submitEntry(page);
    }
    await page.waitForSelector('[data-testid="judging-error"]', { timeout: 10000 });
    check(
      'a safety refusal in a sketch round offers to change a drawing',
      (await page.locator('.judging-title').innerText()) === 'Safety filter' &&
        (await page.getByTestId('edit-entry-p2').innerText()).trim() === "Change Sam's drawing",
      await page.locator('.entry-edit-list').innerText().catch(() => 'no edit list'),
    );
    await page.getByTestId('edit-entry-p2').click();
    await page.waitForSelector('[data-testid="handoff"]');
    check(
      'editing a drawing keeps the round counter on round 3 sketch',
      (await page.locator('.round-pip.is-current .pip-num').innerText()).trim() === '3' &&
        (await page.locator('.round-pip.is-current').innerText()).toLowerCase().includes('sketch'),
    );
    await beginTurn(page, 'Sam');
    const loadedInk = await page.evaluate(() => {
      const canvas = document.querySelector('[data-testid="draw-canvas"]');
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let ink = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] < 180 && data[i + 1] < 180 && data[i + 2] < 180) ink += 1;
      }
      return ink;
    });
    check(
      'the sketch editor opens with the existing drawing on the sheet',
      loadedInk > 500 && !(await page.getByTestId('submit-entry').isDisabled()),
      String(loadedInk),
    );
    await page.getByRole('button', { name: 'Pen colour: Stamp red', exact: true }).click();
    await dragOnCanvas(page, 0.78, 0.78, 0.9, 0.86);
    await submitEntry(page);
    await waitForVerdict(page);
    check(
      'the edited drawing went to the jury as a valid sketch',
      mock.chatCalls[mock.chatCalls.length - 1]?.body?.model === SKETCH_MODEL &&
        mock.problems.length === 0,
      mock.problems.join('; '),
    );
    check('round 3 scores: Mira 60, Sam 87, Jo 43',
      (await page.getByTestId('score-p1').innerText()).startsWith('60') &&
        (await page.getByTestId('score-p2').innerText()).startsWith('87') &&
        (await page.getByTestId('score-p3').innerText()).startsWith('43'));
    check(
      'round 3 ribbon sits on Sam (p2)',
      (await page.locator('[data-testid="verdict-card-p2"] .ribbon').count()) === 1,
    );
    await page.getByTestId('next-round').click();
    await page.waitForSelector('[data-testid="handoff"]');

    console.log('\n[2d] Round 4: pitch with a 402 and a garbled first reply');
    await beginTurn(page, 'Mira');
    await page.getByTestId('pitch-input').fill('Brew Later: a teapot that files your excuses for you.');
    await submitEntry(page);
    await beginTurn(page, 'Sam');
    await page.getByTestId('pitch-input').fill('Socktopus: eight socks that never need a partner.');
    await submitEntry(page);
    await beginTurn(page, 'Jo');
    await page.getByTestId('pitch-input').fill('Desk Vacuum: it eats crumbs and your to-do list.');
    mock.failNextChat.push(402);
    await submitEntry(page);
    await page.waitForSelector('[data-testid="judging-error"]', { timeout: 10000 });
    const errorTitle = await page.locator('.judging-title').innerText();
    check('a 402 from Pollinations shows a balance error', errorTitle === 'Balance too low', errorTitle);
    check(
      'the error screen promises that entries are kept',
      (await page.locator('.error-note').innerText()).includes('3 entries'),
    );
    check(
      'a balance error does not offer the safety edit buttons',
      (await page.locator('[data-testid^="edit-entry-"]').count()) === 0,
    );
    mock.garbleNextChat = true;
    await page.getByRole('button', { name: 'Ask the jury again' }).click();
    await waitForVerdict(page);
    check('the retry after the balance error succeeds', (await page.locator('.verdict-card').count()) === 3);
    check(
      'round 4 scores: Mira 53, Sam 70, Jo 87',
      (await page.getByTestId('score-p1').innerText()).startsWith('53') &&
        (await page.getByTestId('score-p2').innerText()).startsWith('70') &&
        (await page.getByTestId('score-p3').innerText()).startsWith('87'),
    );
    check(
      'the garbled first reply was retried once',
      (await page.locator('.verdict-foot .spend-note').innerText()).includes('2 jury calls'),
    );
    check('final button says "See who wins"', (await page.getByTestId('next-round').innerText()).includes('See who wins'));

    console.log('\n[2e] Final standings');
    await page.getByTestId('next-round').click();
    await page.waitForSelector('[data-testid="final"]');
    check('winner is Sam', (await page.getByTestId('winner-name').innerText()).trim() === 'Sam');
    check('Mira total is 277', (await page.getByTestId('total-p1').innerText()).startsWith('277'));
    check('Sam total is 280', (await page.getByTestId('total-p2').innerText()).startsWith('280'));
    check('Jo total is 254', (await page.getByTestId('total-p3').innerText()).startsWith('254'));
    const standingOrder = await page.locator('.standing-row').evaluateAll((rows) =>
      rows.map((row) => row.getAttribute('data-testid')),
    );
    check('standings are ordered Sam, Mira, Jo', standingOrder.join(',') === 'standing-p2,standing-p1,standing-p3', standingOrder.join(','));
    const finalSpend = await page.locator('.final-spend').innerText();
    check('final screen reports the total spend and jury calls', finalSpend.includes('about $') && finalSpend.includes('5 jury calls'), finalSpend);
    check('final screen names both jury models', finalSpend.includes('GPT-5.4 Nano') && finalSpend.includes('GPT-6 Luna'));
    await screenshot(page, '04-final.png');
    await page.getByTestId('play-again').click();
    await page.waitForSelector('[data-testid="handoff"]');
    check('play again starts a new round 1 with the same players', (await page.locator('.handoff-title').innerText()).includes('Mira'));
    check(
      'mock saw 8 chat requests (5 counted + 2 safety refusals + 1 failed with 402)',
      mock.chatCalls.length === 8,
      String(mock.chatCalls.length),
    );
    check('all mock request-shape checks passed', mock.problems.length === 0, mock.problems.join('; '));
    check('no uncaught page errors', consoleErrors.length === 0, consoleErrors.join(' | '));
    await context.close();
}
