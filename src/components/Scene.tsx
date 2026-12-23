import { slug, type Background } from "@/lib/looks";

/** The scene behind the page, and the plain colour that covers it wherever there is something to read. */
export function Scene({ background }: { background: Background }) {
  return (
    <>
      <Drawing background={background} />
      <div className="veil" />
    </>
  );
}

function Drawing({ background }: { background: Background }) {
  switch (background) {
    case "Misty hills":
    case "Dusk":
    case "Forest":
    case "Still water":
      return <div className="scene painted" style={{ backgroundImage: `url(/scenes/${slug(background)}.webp)` }} />;
    case "Raked sand":
      return (
        <svg aria-hidden="true" viewBox="0 0 1280 800" preserveAspectRatio="xMaxYMax slice" className="scene"><defs><linearGradient id="sf" x1="0" y1="0" x2="0" y2="1"><stop offset=".5" stopColor="#f1e4cf"/><stop offset=".85" stopColor="#f1e4cf" stopOpacity="0"/></linearGradient><linearGradient id="se" x1="0" y1="0" x2="0" y2="1"><stop offset=".86" stopColor="#f1e4cf" stopOpacity="0"/><stop offset=".91" stopColor="#f1e4cf"/></linearGradient></defs><path d="M-20 470q57 -10 115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0M-20 489q57 -10 115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0M-20 508q57 -10 115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0M-20 527q57 -10 115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0M-20 546q57 -10 115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0M-20 565q57 -10 115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0M-20 584q57 -10 115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0M-20 603q57 -10 115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0M-20 622q57 -10 115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0M-20 641q57 -10 115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0M-20 660q57 -10 115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0M-20 679q57 -10 115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0M-20 698q57 -10 115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0M-20 717q57 -10 115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0M-20 736q57 -10 115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0M-20 755q57 -10 115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0M-20 774q57 -10 115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0M-20 793q57 -10 115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0M-20 812q57 -10 115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0t115 0" fill="none" stroke="#dcc5a0" strokeWidth="2.5"/><ellipse cx="1085" cy="668" rx="220" ry="138" fill="#eddcc2"/><g fill="none" stroke="#dcc5a0" strokeWidth="2.5"><ellipse cx="1085" cy="668" rx="58" ry="30"/><ellipse cx="1085" cy="668" rx="77" ry="42"/><ellipse cx="1085" cy="668" rx="96" ry="55"/><ellipse cx="1085" cy="668" rx="115" ry="68"/><ellipse cx="1085" cy="668" rx="134" ry="80"/><ellipse cx="1085" cy="668" rx="153" ry="92"/><ellipse cx="1085" cy="668" rx="172" ry="105"/><ellipse cx="1085" cy="668" rx="191" ry="118"/><ellipse cx="1085" cy="668" rx="210" ry="130"/></g><path d="M0 0H1280V800H0Z" fill="url(#sf)"/><path d="M0 0H1280V800H0Z" fill="url(#se)"/><g><path d="M1040 680c-4-30 18-52 46-52s52 20 48 50c-20 12-74 14-94 2Z" fill="#8b6f5a"/><path d="M1052 660c4-18 18-28 36-28 14 0 26 5 34 14-22-4-50-2-70 14Z" fill="#a88b73"/></g></svg>
      );
    case "First light":
      return (
        <svg aria-hidden="true" viewBox="0 0 1280 800" preserveAspectRatio="xMaxYMax slice" className="scene"><circle cx="1040" cy="640" r="118" fill="#fff0d6"/><circle cx="1040" cy="640" r="190" fill="#fff0d6" opacity=".35"/><path d="M0 660C200 640 380 650 640 646s460 0 640 10V800H0Z" fill="#eeb08d"/><path d="M0 706c260-14 520 8 760 0s380-8 520 0v94H0Z" fill="#e89f7d"/><path d="M0 752c300-10 640 8 1280-4v52H0Z" fill="#e2916f"/><g fill="#fff0d6" opacity=".6"><rect x="960" y="668" width="160" height="5" rx="2.500"/><rect x="985" y="690" width="110" height="5" rx="2.500"/></g></svg>
      );
    case "Enso":
      return (
        <svg aria-hidden="true" viewBox="0 0 1280 800" preserveAspectRatio="xMaxYMax slice" className="scene enso"><path transform="translate(917 564) scale(.2)" d="M1064 164L1081 170L1097 178L1113 186L1129 195L1144 206L1158 217L1171 229L1184 241L1196 255L1207 269L1218 284L1227 299L1236 315L1243 332L1250 349L1255 366L1259 383L1263 401L1265 419L1266 437L1266 455L1265 473L1263 491L1260 509L1255 526L1250 544L1244 560L1236 577L1228 593L1219 608L1209 623L1198 637L1186 650L1174 663L1160 675L1147 686L1132 696L1117 706L1102 714L1086 722L1069 729L1053 734L1036 739L1018 743L1001 745L983 747L966 748L948 747L931 746L914 744L896 740L879 736L863 730L846 724L830 717L815 709L800 700L785 690L771 679L758 668L746 656L734 643L723 629L713 615L703 600L695 585L687 569L681 553L675 536L670 519L667 502L664 484L663 467L662 449L663 432L664 414L667 397L671 380L675 363L681 346L688 330L695 314L704 299L713 284L724 270L735 257L747 244L760 232L773 221L787 210L802 201L817 192L832 184L848 177L865 172L881 167L898 163L915 160L933 159L950 159L950 162L933 164L916 166L900 170L883 174L867 180L852 186L837 193L822 201L807 210L794 219L781 230L768 241L756 253L745 265L735 278L725 292L716 306L709 321L702 336L695 352L690 367L686 383L682 400L680 416L678 433L678 449L678 466L680 483L682 499L685 515L690 532L695 547L701 563L708 578L716 593L725 607L734 620L745 634L756 646L768 658L780 669L793 679L807 688L822 697L836 705L852 712L867 717L883 722L899 726L916 729L932 731L949 732L966 732L982 731L999 729L1015 726L1031 722L1047 717L1063 711L1078 705L1092 697L1106 688L1120 679L1133 669L1145 658L1157 647L1168 634L1178 621L1188 608L1196 594L1204 580L1211 565L1217 550L1222 535L1226 519L1230 503L1232 487L1233 471L1234 455L1233 439L1232 422L1230 406L1227 391L1223 375L1218 360L1212 345L1205 330L1198 316L1190 302L1181 289L1171 276L1160 263L1149 252L1137 241L1125 231L1112 221L1098 212L1084 204L1069 197L1054 191Z" fill="#c98567"/></svg>
      );
    case "Candle":
      return (
        <>
          <div aria-hidden="true" className="scene glow" /><svg aria-hidden="true" width="90" height="190" viewBox="0 0 90 190" className="candle"><path d="M45 6c16 26 22 38 22 52a22 22 0 0 1-44 0c0-14 8-26 22-52Z" fill="#ffb85c"/><path d="M45 36c8 13 11 18 11 26a11 11 0 0 1-22 0c0-8 4-13 11-26Z" fill="#fff1cf"/><path d="M44 78h2v14h-2Z" fill="#2a1a14"/><path d="M22 92h46v92H22Z" fill="#e9cfa8"/><path d="M52 92h16v92H52Z" fill="#c9a679"/><path d="M12 180h66v8H12Z" fill="#8a5a33"/></svg>
        </>
      );
    default:
      return null;
  }
}
