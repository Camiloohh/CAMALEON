import { expect, test } from '@playwright/test';

test('las fuentes de los tutoriales se pueden seleccionar sin Google Fonts', async ({ page }) => {
  await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort());
  await page.goto('/');
  await page.getByTestId('home-example').click();
  await page.getByTestId('canvas-artboard').waitFor();
  await page.locator('[data-tool-id="text"]').first().click();
  const picker = page.getByTestId('header-font-picker');

  for (const [id, name] of [['cromo-nova', 'Cromo Nova CM'], ['tinta-fractura', 'Tinta Fractura CM']]) {
    await picker.click();
    await page.getByTestId('header-font-picker-search').fill(name);
    await page.getByTestId(`header-font-picker-option-${id}`).click();
    await expect(picker).toHaveAttribute('title', new RegExp(name));
    const loaded = await page.evaluate(async family => {
      const faces = await document.fonts.load(`48px "${family}"`, 'RT Año 0123456789');
      return faces.some(face => face.status === 'loaded');
    }, name);
    expect(loaded).toBe(true);

    const sameOutlines = await page.evaluate(family => {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 80;
      const ctx = canvas.getContext('2d')!;
      ctx.font = `48px "${family}"`;
      const render = (text: string) => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillText(text, 5, 55);
        return canvas.toDataURL();
      };
      return ['abcdefghij', 'klmnopqrst', 'uvwxyz', 'áéíóúüñ'].every(
        text => render(text) === render(text.toUpperCase())
      );
    }, name);
    expect(sameOutlines).toBe(true);
  }
});
