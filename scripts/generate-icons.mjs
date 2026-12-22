import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';

const icons = new URL('../public/icons/', import.meta.url);
copyFileSync(new URL('../src/shared/mascots/idle.png', import.meta.url), new URL('icon-48.png', icons));

// The 16px and 128px PNGs are pre-sized artwork. Keep the favicon self-contained.
const idle = readFileSync(new URL('icon-128.png', icons)).toString('base64');
writeFileSync(new URL('icon.svg', icons), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <image width="128" height="128" href="data:image/png;base64,${idle}"/>
</svg>
`);
