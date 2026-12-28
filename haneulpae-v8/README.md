# 하늘패

친구들끼리 방을 만들어 하는 온라인 타일 게임입니다. 3~5명이 할 수 있고, 빈자리는 컴퓨터로 채울 수 있습니다.

## 1. 내 PC에서 해보기

1. https://nodejs.org 에서 Node.js LTS 버전을 설치합니다. (처음 한 번만)
2. 압축을 풀고 `start.bat`을 더블클릭합니다. 맥은 터미널에서 이 폴더로 이동해 `node server.js`를 실행합니다.
3. 브라우저에서 http://localhost:3000 이 열립니다.
4. 방을 만들고 "컴퓨터 추가"를 두 번 누르면 혼자서도 해볼 수 있습니다.

검은 창을 닫으면 게임이 꺼집니다. 같은 와이파이에 있는 친구는 검은 창에 나오는 "같은 와이파이에서" 주소로 들어올 수 있습니다. 윈도우 방화벽 창이 뜨면 허용을 눌러야 합니다.

## 2. 인터넷에 올리기

GitHub에 올리면 Render가 자동으로 새 버전을 켭니다. (Root Directory: 이 폴더, Build: `npm install`, Start: `npm start`)

회원과 기록을 오래 보관하려면 Render의 Environment에 `DATABASE_URL`을 만들고 Postgres 주소(Neon 등)를 넣습니다. 이 주소는 비밀번호와 같으니 GitHub에 올리지 마세요. 없으면 기록이 `data.json`에 저장되고, 무료 서버가 다시 켜질 때 지워집니다.

## 파일

- `rules.js`: 족보, 서열, 점수, 컴퓨터 플레이어
- `server.js`: 방, 차례, 연결 관리
- `accounts.js`: 가입, 로그인, 내 기록
- `store.js`: 회원과 기록 저장
- `index.html`: 게임 화면
