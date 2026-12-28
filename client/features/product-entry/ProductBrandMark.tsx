import React from 'react';
import { Image } from 'react-native';

export const PRODUCT_BRAND = 'DOUHAOYUY';

// Approved comma fish v1: Confluence page 418021400.
const fish = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 44 44" role="img" aria-label="逗号鱼">
  <circle cx="22" cy="22" r="22" fill="#F8E5D3"/>
  <ellipse cx="22" cy="20.5" rx="12" ry="9.5" fill="#BF5529"/>
  <path d="M13 22 8 27 7 33 10 35 15 34 20 28 24 24Z" fill="#BF5529"/>
  <ellipse cx="10" cy="33" rx="3" ry="2" fill="#BF5529"/>
  <ellipse cx="26" cy="23.5" rx="7" ry="5.5" fill="#DE814A"/>
  <path d="M22.4 16.1 A4.5 5.5 0 0 1 22.3 26.9" fill="none" stroke="#FCE4CF" stroke-width="1.4"/>
  <circle cx="28.5" cy="18.5" r="1.5" fill="#45281D"/>
</svg>`;

const fishImage = { uri: 'data:image/svg+xml,' + encodeURIComponent(fish) };

export function ProductBrandMark({ size = 30 }: { size?: number }) {
  return <Image source={fishImage} style={{ width: size, height: size }} resizeMode="contain" accessible={false} />;
}
