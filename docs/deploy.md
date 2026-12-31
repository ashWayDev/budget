# 배포

| 환경 | 언제 | Worker | 주소 |
|---|---|---|---|
| 개발 | `main`에 push | `budget-dev` | https://dev-budget.ashway.space |
| production | `v*` tag를 push | `budget` | https://budget.ashway.space |

`.github/workflows/deploy.yml`이 `npm run check`를 통과한 뒤 배포한다. `public/`의 파일과, 컴퓨터와 휴대폰을 이어 주는 중계(`src/worker.js`)를 올린다.

입력한 내용은 주소마다 따로 저장된다. 개발 주소에 쓴 내용은 production에서 보이지 않는다.

## production에 내보내기

```sh
git checkout main && git pull
git tag v0.1.0          # 이전보다 큰 번호
git push origin v0.1.0
```

잘못 내보냈으면 Actions에서 이전 tag의 실행을 "Re-run".

## 처음 한 번 할 것

레포 secret 두 개가 필요하다. 토큰 값은 어떤 문서에도 적지 않는다.

- `CLOUDFLARE_API_TOKEN`: 이 앱 전용 토큰. 권한: Account(Workers Scripts Edit, Account Settings Read), Zone ashway.space(Workers Routes Edit, DNS Edit, Zone Read)
- `CLOUDFLARE_ACCOUNT_ID`: Cloudflare 계정 ID

도메인은 배포할 때 Custom Domain으로 붙고 DNS 레코드와 인증서가 자동으로 생긴다.
