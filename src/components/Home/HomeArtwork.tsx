import { memo } from 'react';

// Vector masthead. The glow, illustration and leaf highlights pick up the active theme.
export const HomeArtwork = memo(function HomeArtwork() {
  return (
    <svg className="home-art" viewBox="0 0 680 260" aria-hidden="true">
      <defs>
        <linearGradient id="home-sky" x2="0" y2="1">
          <stop stopColor="#082733" /><stop offset=".59" stopColor="#187476" />
          <stop offset="1" stopColor="#7ec99b" />
        </linearGradient>
        <linearGradient id="home-skin" x2=".45" y2="1">
          <stop stopColor="#fff58a" /><stop offset=".33" stopColor="#c5ef60" />
          <stop offset=".56" stopColor="var(--home-lime)" />
          <stop offset=".82" stopColor="#1cc69d" /><stop offset="1" stopColor="#077c83" />
        </linearGradient>
        <linearGradient id="home-leaf" x2="1" y2=".8">
          <stop stopColor="#46dbaf" /><stop offset="1" stopColor="#05555b" />
        </linearGradient>
        <linearGradient id="home-moon" x2="0" y2="1">
          <stop stopColor="#fff6bc" /><stop offset="1" stopColor="var(--home-lime)" stopOpacity=".3" />
        </linearGradient>
        <pattern id="home-scales" patternUnits="userSpaceOnUse" width="10" height="8">
          <circle cx="2" cy="2" r="1.45" fill="#025960" />
          <circle cx="7" cy="6" r="1.25" fill="#f5ffba" />
        </pattern>
        <path id="home-body" d="M296 88Q337 32 408 63Q456 82 489 143L478 161Q451 132 411 148Q348 181 292 147Z" />
        <clipPath id="home-hide"><use href="#home-body" /></clipPath>
        <g id="home-frond">
          <path d="M0 0Q22 -70 124 -56Q91 -14 0 0Z" />
          <path d="M0 0Q53 -39 115 -53Q32 -37 0 0Z" fill="#032b33" opacity=".55" />
        </g>
        <path id="home-star" d="M0 -7Q1 0 6 0Q1 1 0 7Q-1 1 -6 0Q-1 0 0 -7" />
      </defs>
      <path fill="url(#home-sky)" d="M0 0H680V260H0Z" />
      <circle cx="356" cy="125" r="163" fill="var(--camaleon-accent)" opacity=".12" />
      <circle cx="356" cy="125" r="132" fill="url(#home-moon)" />
      <g fill="none" stroke="#edffbc" opacity=".33">
        <circle cx="356" cy="125" r="144" /><circle cx="356" cy="125" r="192" />
      </g>
      <path fill="#0e7875" opacity=".55" d="M0 98Q48 39 126 97T275 120T405 141T557 72T680 91V260H0Z"/>
      <path fill="#075059" d="M0 135Q75 83 152 145T335 149T500 132Q587 116 680 39V260H0Z" />
      <g fill="#fff7bf">
        {[[193,63],[164,137],[475,38],[549,77],[598,161],[110,29]].map(([x,y]) =>
          <use key={x} href="#home-star" x={x} y={y} />)}
        {Array.from({ length: 33 }, (_, i) =>
          <circle key={i} cx={92 + (i * 107) % 584} cy={8 + (i * 59) % 177} r={i % 3 === 0 ? 1.9 : 1} opacity=".65" />)}
      </g>
      <g fill="#062e36">
        <use href="#home-frond" transform="translate(680 120) rotate(211) scale(1.2)" />
        <use href="#home-frond" transform="translate(650 260) rotate(275) scale(1.4)" />
        <use href="#home-frond" transform="translate(680 218) rotate(210)" />
        <use href="#home-frond" transform="translate(184 260) rotate(-90) scale(1.4)" />
        <use href="#home-frond" transform="translate(226 243) rotate(-57)" />
        <use href="#home-frond" transform="translate(92 230) rotate(-23)" />
        <path d="M680 0H506Q595 15 608 51T680 103Z" />
      </g>
      <g fill="url(#home-leaf)">
        <use href="#home-frond" transform="translate(679 35) rotate(188) scale(1.2)" />
        <use href="#home-frond" transform="translate(600 -6) rotate(165) scale(.74)" />
        <use href="#home-frond" transform="translate(676 91) rotate(143) scale(.92)" />
        <use href="#home-frond" transform="translate(205 247) rotate(-84) scale(.87)" />
        <use href="#home-frond" transform="translate(147 237) rotate(-20) scale(.85)" />
      </g>
      <path d="M56 260Q187 144 434 183Q577 200 689 248V268H550Q314 158 132 264Z" fill="#082533" />
      <path d="M110 230C224 153 455 154 686 245Q616 225 539 209Q269 141 110 230" fill="#cf935e" />
      <path d="M255 207Q364 177 543 227Q390 194 255 207" fill="#17616a" />
      <g strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M322 137L305 158L330 175L322 184M392 127L380 154L414 178L405 188"
          stroke="#046468" strokeWidth="15" />
        <path d="M452 119C482 125 475 211 542 197C614 182 582 87 532 106C485 123 505 178 539 169C565 162 554 132 537 138Q524 143 535 151"
          stroke="url(#home-skin)" strokeWidth="15" />
        <path d="M433 139C477 112 463 204 539 197C466 196 502 87 422 83Z" fill="url(#home-skin)" />
        <path d="M504 188C560 223 605 162 570 120" stroke="#c0ff79" strokeWidth="2" />
      </g>
      <use href="#home-body" fill="url(#home-skin)" />
      <g clipPath="url(#home-hide)">
        <path fill="#037f75" opacity=".54" d="M326 46Q357 87 333 121Q344 74 300 74ZM354 38Q393 89 371 128Q374 76 333 41ZM388 41Q429 83 413 120Q412 82 365 42ZM420 54Q469 92 448 128Q446 89 405 64Z" />
        <path d="M305 145Q359 130 420 108L399 121L435 114Q396 132 319 149Z" fill="#f7fb99" />
        <path fill="url(#home-scales)" opacity=".5" d="M294 37H498V176H294Z" />
      </g>
      <path fill="#fff698" d="M313 68L319 53L327 60L332 48L341 55L348 44L355 53L363 43L371 53L380 46L385 55L396 50L399 59L412 57L411 65Q361 43 313 68Z" />
      <path d="M206 127Q217 99 259 79L298 38Q317 20 321 55L332 120Q334 156 282 155Q225 157 206 137Q203 133 206 127" fill="url(#home-skin)" />
      <path d="M217 114Q241 97 267 95L310 44L305 116Q290 139 249 136Z" fill="#effc82" opacity=".48" />
      <path d="M205 130Q243 144 285 126" fill="none" stroke="#063f46" strokeLinecap="round" strokeWidth="3.6"/>
      <circle cx="224" cy="119" r="2.5" fill="#13655d"/>
      <circle cx="267" cy="101" r="27" fill="#128a73"/>
      <circle cx="266" cy="99" r="24" fill="#fff799" />
      <circle cx="265" cy="99" r="19" fill="#ffae44" />
      <circle cx="261" cy="100" r="14" fill="#082637" />
      <circle cx="256" cy="95" r="4.7" fill="white" />
      <g fill="#f8ffb1">
        <circle cx="298" cy="94" r="3" /><circle cx="306" cy="104" r="4" /><circle cx="298" cy="114" r="2" />
        <circle cx="314" cy="118" r="3" /><circle cx="310" cy="83" r="2" />
      </g>
      <path fill="url(#home-skin)" d="M322 122Q334 115 338 131L345 157Q347 165 336 169L306 180L302 188Q297 190 297 182L291 190Q285 189 288 182L282 186Q275 186 280 178L315 156Q307 130 322 122ZM416 126Q422 106 445 117L471 142Q480 151 469 160L447 180L457 190Q457 198 448 193L440 188L444 196Q442 200 435 196L426 187L421 195Q414 198 415 188L440 155Q408 151 416 126Z"/>
      <g fill="#031e2a">
        <use href="#home-frond" transform="translate(680 275) rotate(238) scale(1.43)" />
        <use href="#home-frond" transform="translate(614 271) rotate(199)" />
        <use href="#home-frond" transform="translate(350 267) rotate(-4) scale(.88)" />
        <use href="#home-frond" transform="translate(147 273) rotate(-5) scale(1.5)" />
      </g>
      <g fill="url(#home-leaf)">
        <use href="#home-frond" transform="translate(680 254) rotate(261) scale(.89)" />
        <use href="#home-frond" transform="translate(658 272) rotate(222) scale(.85)" />
        <use href="#home-frond" transform="translate(165 282) rotate(-42) scale(.78)" />
      </g>
    </svg>
  );
});
