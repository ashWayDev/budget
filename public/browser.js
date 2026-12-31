// 홈 화면 설치를 위해 지금 어떤 브라우저인지 가리고, 크롬으로 여는 주소를 만든다.
export const isIOSDevice = (ua, touchPoints = 0) =>
  /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1); // 아이패드는 맥이라고 알린다

const OTHER_IOS = /KAKAO|NAVER|Daum|Instagram|FBAN|FBAV|Line\/|GSA\/|FxiOS|EdgiOS|Whale|OPiOS|OPT\/|DuckDuckGo/i;

// 카카오톡 같은 앱 안의 브라우저이거나, 크롬(아이폰은 사파리도)이 아닌 휴대폰 브라우저인지.
export function needsChrome(ua, touchPoints = 0) {
  if (isIOSDevice(ua, touchPoints)) {
    if (/CriOS\//.test(ua)) return false;
    return OTHER_IOS.test(ua) || !/Version\/.*Safari\//.test(ua);
  }
  // 다른 브라우저와 앱 안의 브라우저는 크롬의 형식 중간이나 끝에 자기 이름을 덧붙인다.
  return /Android/.test(ua) && !/Gecko\) Chrome\/[\d.]+ (Mobile )?Safari\/[\d.]+$/.test(ua);
}

export function chromeLink(href, ios) {
  const { protocol, host, pathname } = new URL(href);
  const scheme = protocol.slice(0, -1);
  if (ios) return `${scheme === 'https' ? 'googlechromes' : 'googlechrome'}://${host}${pathname}`;
  return `intent://${host}${pathname}#Intent;scheme=${scheme};package=com.android.chrome;end`;
}

// 카카오톡에서 휴대폰의 기본 브라우저로 여는 주소. 카카오톡이 아니면 null.
export const kakaoExternalLink = (href, ua) =>
  (/KAKAOTALK/i.test(ua) ? `kakaotalk://web/openExternal?url=${encodeURIComponent(href)}` : null);
