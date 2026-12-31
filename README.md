<div align="center">

<img src="public/icon-192.png" width="88" alt="예산관리 아이콘">

# 예산관리

**이번 달에 얼마나 더 써도 되는지 보여주는 가계부 웹앱**

[![check and deploy](https://github.com/ashWayDev/budget/actions/workflows/deploy.yml/badge.svg)](https://github.com/ashWayDev/budget/actions/workflows/deploy.yml)
[![version](https://img.shields.io/github/v/tag/ashWayDev/budget?label=version&color=1f6b45)](https://github.com/ashWayDev/budget/tags)
![PWA](https://img.shields.io/badge/PWA-offline-1f6b45)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-f38020?logo=cloudflare&logoColor=white)

[**앱 열기**](https://budget.ashway.space) · [기능](#-기능) · [사용법](#-사용법) · [개발](#%EF%B8%8F-개발) · [배포](docs/deploy.md)

<img src="docs/images/phone-light.png" width="270" alt="라이트 모드의 월별 화면. 여분과 고정 지출 목록이 보인다"> &nbsp; <img src="docs/images/phone-dark.png" width="270" alt="다크 모드의 월별 화면">

</div>

> [!NOTE]
> **여분 = 현금 − 지출 예정**
>
> 지출 예정은 아직 체크하지 않은 고정 지출과 카드 누적액을 더한 금액이다.

## ✨ 기능

- 💰 **여분 계산**: 현금과 카드 누적액을 고치면 바로 다시 계산한다
- ✅ **고정 지출**: 나간 항목을 체크하고, 일부만 지출한 금액도 적고, 그룹으로 묶고, 끌어서 순서를 바꾼다
- 📋 **템플릿**: 매달 나가는 항목을 한 번 만들어 원하는 달에 가져온다
- 🎁 **별도 자금**: 휴가비나 복지포인트처럼 따로 쓰는 돈의 계획을 세운다
- 💻 **컴퓨터에서 쓰기**: QR로 휴대폰과 연결해 큰 화면에서 보고 고친다
- 📊 **엑셀 백업**: 수식이 들어 있는 엑셀로 내보내고, 고친 파일을 다시 불러온다
- 🌙 **다크 모드**, 📴 **오프라인**, 📱 **홈 화면 설치**

## 🔒 기록이 저장되는 곳

계정도 데이터베이스도 없다. 기록은 **쓰고 있는 기기의 브라우저 저장 공간에만** 남는다.

> [!IMPORTANT]
> 앱을 지우거나 기기를 잃어버리면 기록도 사라진다. 가끔 엑셀로 내보내 두는 것이 좋다.

컴퓨터와 연결할 때는 기록이 중계 서버를 지나가지만, QR 안의 열쇠로 암호화되어 있어 서버는 내용을 볼 수 없고 저장하지도 않는다.

```mermaid
sequenceDiagram
    participant P as 📱 휴대폰 (기록 보관)
    participant W as ☁️ 중계 (Worker)
    participant C as 💻 컴퓨터
    C->>P: QR로 열쇠 전달 (서버를 거치지 않음)
    P->>W: 암호화한 기록
    W->>C: 그대로 전달
    C->>W: 암호화한 수정
    W->>P: 그대로 전달
    P-->>C: 저장했다는 답
```

## 📖 사용법

### 홈 화면에 설치

[budget.ashway.space](https://budget.ashway.space)를 열고 화면의 안내를 따른다. 안드로이드는 설치 버튼으로, 아이폰은 공유 메뉴의 "홈 화면에 추가"로 설치한다. 카카오톡 같은 앱 안이나 다른 브라우저에서 열었으면 **크롬으로 열기**를 눌러 크롬에서 설치한다.

### 컴퓨터에서 보고 고치기

1. 컴퓨터에서 같은 주소를 열고 **⋯ → 휴대폰 기록 보기**를 누른다
2. 휴대폰 앱에서 **⋯ → 컴퓨터에서 보기**를 누르고 QR을 찍는다
3. 컴퓨터에서 고친 내용은 휴대폰에 저장된다. 컴퓨터에는 남지 않는다

연결은 최대 12시간이고, 그동안 휴대폰 앱을 켜 두어야 한다.

<img src="docs/images/desktop.png" width="720" alt="컴퓨터 화면. 왼쪽에 월별 기록, 오른쪽에 이번 달 여분과 고정 지출이 보인다">

### 엑셀로 백업하고 불러오기

**⋯ → 백업 파일 내보내기**를 누르면 요약, 달, 템플릿, 별도 자금이 시트로 나뉜 `예산관리.xlsx`가 만들어진다. 이름이 늘 같아서 같은 폴더에 저장하며 이전 파일을 대치하면 된다. 엑셀에서 고친 뒤 **백업 파일 불러오기**로 되돌릴 수 있다. 불러오면 앱에 있던 내용은 모두 바뀐다.

## 🛠️ 개발

Node 22 이상이 필요하다. 빌드 과정이 없어서 파일을 고치고 새로고침하면 된다.

```bash
npm install
npm run dev     # http://localhost:8123
```

| 명령 | 하는 일 |
| :--- | :--- |
| `npm run dev` | 화면과 중계를 함께 띄운다 |
| `npm test` | 계산, 백업, 연결 암호화 테스트 |
| `npm run check` | 테스트와 배포 설정 검사. 커밋 전에 통과시킨다 |

### 구조

```
├─ public/           # 화면. 순수 HTML, CSS, JavaScript
│  ├─ app.js         #   화면, 저장, 기기 연결
│  ├─ logic.js       #   여분 계산, 템플릿, 그룹, 기록 형식 검사
│  ├─ pair.js        #   암호화된 기기 연결
│  ├─ backup.js      #   엑셀 백업의 모양
│  ├─ xlsx.js        #   엑셀 파일 쓰기와 읽기
│  ├─ sw.js          #   오프라인 사본
│  └─ vendor/qr/     #   QR 만들기와 읽기 (npm qr 패키지를 그대로 복사)
├─ src/worker.js     # 컴퓨터와 휴대폰을 잇는 중계 (Cloudflare Worker, Durable Object)
├─ test/             # 테스트 (node --test)
└─ docs/deploy.md    # 배포 방법
```

## 🚀 배포

GitHub Actions가 검사를 통과한 코드만 Cloudflare에 배포한다. 자세한 내용은 [docs/deploy.md](docs/deploy.md)에 있다.

| 환경 | 언제 | 주소 |
| :--- | :--- | :--- |
| 개발 | `main`에 push | [dev-budget.ashway.space](https://dev-budget.ashway.space) |
| 실제 | `v*` 태그 push | [budget.ashway.space](https://budget.ashway.space) |

## 🙏 사용한 것

- [qr](https://github.com/paulmillr/qr) (Paul Miller, MIT): QR 코드 만들기와 읽기
