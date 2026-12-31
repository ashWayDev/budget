# 예산관리

이번 달에 얼마나 더 써도 되는지 보여주는 웹앱.

> 여분 = 현금 − 지출 예정 (체크하지 않은 고정 지출 + 카드 누적액)

입력한 내용은 서버로 보내지 않고 사용하는 브라우저(홈 화면 앱)의 저장 공간에만 남는다.

```bash
npm run dev   # http://localhost:8123
npm test
```

- `public/logic.js`: 계산, 템플릿, 그룹, 백업 형식 검사
- `public/app.js`: 화면과 저장
- `public/sw.js`: 오프라인 사용

배포는 [docs/deploy.md](docs/deploy.md)를 따른다. `main`에 push하면 개발 주소, `v*` tag를 push하면 실제 주소에 올라간다.
