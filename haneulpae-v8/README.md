# 하늘패

친구들끼리 방을 만들어 하는 온라인 타일 게임입니다. 3~5명이 할 수 있고, 빈자리는 컴퓨터로 채울 수 있습니다.

## 1. 내 PC에서 해보기

1. https://nodejs.org 에서 Node.js LTS 버전을 설치합니다. (처음 한 번만)
2. 압축을 풀고 `start.bat`을 더블클릭합니다. 맥은 터미널에서 이 폴더로 이동해 `node server.js`를 실행합니다.
3. 브라우저에서 http://localhost:3000 이 열립니다.
4. 방을 만들고 "컴퓨터 추가"를 두 번 누르면 혼자서도 해볼 수 있습니다.

검은 창을 닫으면 게임이 꺼집니다. 같은 와이파이에 있는 친구는 검은 창에 나오는 "같은 와이파이에서" 주소로 들어올 수 있습니다. 윈도우 방화벽 창이 뜨면 허용을 눌러야 합니다.

## 2. 인터넷에 올리기 (Render 무료 서버)

1. GitHub에 가입하고 새 저장소(New repository)를 만듭니다.
2. "uploading an existing file"을 눌러 이 폴더의 파일을 모두 끌어다 놓고 Commit changes를 누릅니다.
3. Render에 GitHub 계정으로 가입합니다.
4. New > Web Service에서 방금 만든 저장소를 고릅니다.
5. Build Command는 `npm install`, Start Command는 `npm start`, 요금제는 Free를 고르고 만듭니다.
6. 배포가 끝나면 나오는 `https://이름.onrender.com` 주소를 친구들에게 보냅니다.

무료 서버는 15분 동안 접속이 없으면 잠들고, 잠들거나 재시작하면 진행 중이던 방과 점수가 사라집니다.

## 입장 비밀번호

Render의 Environment에 `GAME_PASSWORD`를 만들고 비밀번호를 넣으면 그 비밀번호를 아는 사람만 방을 만들거나 들어올 수 있습니다. 지우면 누구나 들어올 수 있습니다. 비밀번호를 코드에 적지 마세요.

## 파일

- `rules.js`: 족보, 서열, 점수, 컴퓨터 플레이어
- `server.js`: 방, 차례, 방 기록, 연결 관리
- `index.html`: 게임 화면
