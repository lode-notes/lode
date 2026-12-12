import folio from '../../templates/themes/folio/manifest.json';
import folioCss from '../../templates/themes/folio/theme.css?raw';
import switchyard from '../../templates/themes/switchyard/manifest.json';
import switchyardCss from '../../templates/themes/switchyard/theme.css?raw';
import { decodeStylePackage } from './style-library';

export const referenceThemes = [[switchyard, switchyardCss], [folio, folioCss]].map(([manifest, css]) =>
  decodeStylePackage(JSON.stringify({ format: 1, manifest, css })));
