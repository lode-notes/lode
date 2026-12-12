<script lang="ts">
  let { scene }: { scene: 'folder' | 'writing' | 'links' | 'compass' } = $props();
</script>

<svg viewBox="0 0 304 244" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="tour-ink" x1="55" y1="46" x2="248" y2="212" gradientUnits="userSpaceOnUse">
      <stop stop-color="#355c4a" />
      <stop offset="1" stop-color="#172f28" />
    </linearGradient>
    <path id="tour-star" d="M0-7C0-2 2 0 7 0C2 0 0 2 0 7C0 2-2 0-7 0C-2 0 0-2 0-7Z" />
  </defs>

  <g stroke="#afddbb" opacity=".23">
    <path d="M152 4v236M11 122h282" stroke-dasharray="2 6" />
    <circle cx="152" cy="122" r="98" />
    <circle cx="152" cy="122" r="112" stroke-dasharray="1 6" />
    <path d="M21 43V22h21m220 0h21v21m0 158v21h-21m-220 0H21v-21" />
  </g>

  <g fill="#bfe6c6">
    <use href="#tour-star" x="48" y="68" />
    <use href="#tour-star" x="255" y="176" />
    <circle cx="56" cy="181" r="2" opacity=".55" />
    <circle cx="247" cy="67" r="2" opacity=".55" />
    <circle cx="204" cy="28" r="2" opacity=".55" />
    <circle cx="97" cy="216" r="2" opacity=".55" />
  </g>

  <g stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5">
    {#if scene === 'folder'}
      <path d="M61 166V100a9 9 0 0 1 9-9h43l15 13h95a9 9 0 0 1 9 9v62H61z" fill="#17332a" stroke="#8dc6a5" />
      <path d="M111 131V59a6 6 0 0 1 6-6h48l24 24v54z" fill="#244837" stroke="#bfdfbe" />
      <path d="M165 53v24h24m-62 11h22m-22 13h45" stroke="#bfdfbe" />
      <path d="M62 173l13-52a8 8 0 0 1 8-6h151a8 8 0 0 1 8 10l-13 52a8 8 0 0 1-8 6H70a8 8 0 0 1-8-10z" fill="url(#tour-ink)" stroke="#a9d9b6" />
      <path d="M89 146h33m-35 11h22" stroke="#9fd4af" opacity=".65" />
      <path d="M210 143v17m-8-8h17" stroke="#e4c38b" />
      <use href="#tour-star" x="204" y="57" fill="#e4c38b" />
    {:else if scene === 'writing'}
      <rect x="78" y="50" width="145" height="146" rx="8" transform="rotate(5 78 50)" fill="#193229" stroke="#588572" />
      <rect x="79" y="46" width="133" height="144" rx="8" fill="url(#tour-ink)" stroke="#b0dcb9" />
      <path d="M99 46v144m-25-115h13m-13 20h13m-13 20h13m-13 20h13m-13 20h13" stroke="#8dc6a5" />
      <path d="M118 74h43m-43 13h28m-28 22h67m-67 13h58m-58 13h42m-42 22h24" stroke="#b4dec0" />
      <path d="M158 162l8-22 64-64a7 7 0 0 1 10 0l4 4a7 7 0 0 1 0 10l-64 64z" fill="#dec398" stroke="#f2d9aa" />
      <path d="M166 140l14 14m43-71 14 14m-64 50 56-56" stroke="#515442" />
      <use href="#tour-star" x="241" y="119" fill="#e4c38b" />
    {:else if scene === 'links'}
      <path d="M98 96h33a19 19 0 0 1 19 19v18a19 19 0 0 0 19 19h31m-55-34 37-43m-32 55-40 42" stroke="#8dc6a5" stroke-dasharray="3 5" />
      <rect x="57" y="74" width="68" height="46" rx="7" fill="#244837" stroke="#87b79d" />
      <rect x="182" y="48" width="57" height="42" rx="7" fill="#244837" stroke="#87b79d" />
      <rect x="185" y="131" width="68" height="46" rx="7" fill="#244837" stroke="#87b79d" />
      <rect x="66" y="153" width="58" height="42" rx="7" fill="#244837" stroke="#87b79d" />
      <path d="M68 89h34m-34 12h23m105-38h29m-29 11h20m-18 72h37m-37 12h24M78 168h32m-32 11h19" stroke="#a9cfb3" />
      <circle cx="151" cy="123" r="25" fill="url(#tour-ink)" stroke="#edce96" />
      <path d="M146 127l10-10m-12 3-4 4a5 5 0 0 0 7 7l4-4m0-8 4-4a5 5 0 0 1 7 7l-4 4" stroke="#edce96" />
    {:else}
      <circle cx="152" cy="122" r="76" fill="url(#tour-ink)" stroke="#abd6b7" />
      <circle cx="152" cy="122" r="62" stroke="#8dc6a5" opacity=".6" />
      <path d="M152 53v12m0 114v12m-69-69h12m114 0h12m-118-49 8 8m82 82 8 8m0-98-8 8m-82 82-8 8" stroke="#abd6b7" />
      <path d="M185 83l-18 54-48 24 18-54z" fill="#e4c38b" stroke="#f2d9aa" />
      <path d="M185 83l-18 54-30-30z" fill="#bce4c5" stroke="#cdecd4" />
      <circle cx="152" cy="122" r="6" fill="#203a2f" stroke="#f2d9aa" />
      <use href="#tour-star" x="236" y="55" fill="#e4c38b" />
    {/if}
  </g>
</svg>
