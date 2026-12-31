# 예산관리

이번 달에 얼마나 더 써도 되는지 보여주는 웹앱.

> 여분 = 현금 − 지출 예정 (체크하지 않은 고정 지출 + 카드 누적액)

입력한 내용은 사용하는 브라우저(홈 화면 앱)의 저장 공간에만 남고, 서버에는 저장하지 않는다.

```bash
npm run dev   # http://localhost:8123
npm test
```

- `public/logic.js`: 계산, 템플릿, 그룹, 백업 형식 검사
- `public/app.js`: 화면과 저장
- `public/backup.js`, `public/xlsx.js`: 엑셀 백업 내보내기와 불러오기
- `public/sw.js`: 오프라인 사용

배포는 [docs/deploy.md](docs/deploy.md)를 따른다. `main`에 push하면 개발 주소, `v*` tag를 push하면 실제 주소에 올라간다.

## 컴퓨터에서 보기

컴퓨터의 ⋯ 메뉴 "휴대폰 기록 보기"로 QR을 띄우고, 휴대폰 앱의 ⋯ 메뉴 "컴퓨터에서 보기"로 찍는다. 컴퓨터에서 고친 내용은 휴대폰에 저장되고, 컴퓨터에는 남지 않는다.

기록은 QR 안의 열쇠로 암호화되어 `src/worker.js`의 중계를 지나간다. 열쇠는 서버로 가지 않으므로 중계는 내용을 볼 수 없다. 연결은 최대 12시간이다.

`public/vendor/qr`은 npm `qr` 패키지의 `index.js`, `decode.js`를 그대로 복사한 것이다.
