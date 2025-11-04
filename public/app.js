// v0.8.3 - MoveNet + WASM fallback + 음성 정책 우회
let routineJSON = null, detector, paused = false, rafId = null, ctx, video, overlay;

document.addEventListener("DOMContentLoaded", () => {
  ["#step2", "#step3", "#sessionArea"].forEach(sel =>
    document.querySelector(sel)?.classList.add("hidden")
  );
  document.getElementById("toStep2").onclick = () => showStep(2);
  document.getElementById("back1").onclick = () => showStep(1);
  document.getElementById("requestRoutine").onclick = requestRoutine;
  showStep(1);
  speak("AI 헬스코치가 준비 중입니다.");
});

// ✅ 사용자 입력값 수집
function collectUserInput() {
  const eq = Array.from(document.querySelectorAll(".eq:checked")).map(e => e.value);
  const iss = Array.from(document.querySelectorAll(".iss:checked")).map(e => e.value);
  return {
    sex: sex.value, age: age.value, height: height.value, weight: weight.value,
    bodyfat: bodyfat.value, level: level.value, environment: environment.value,
    goal: goal.value, targetWeight: targetWeight.value, periodWeeks: periodWeeks.value,
    daysPerWeek: daysPerWeek.value, sleepHours: sleepHours.value, diet: diet.value,
    equipment: eq, issues: iss
  };
}

// ✅ 루틴 요청
async function requestRoutine() {
  const btn = requestRoutine;
  btn.disabled = true;
  btn.textContent = "AI 분석 중...";
  try {
    const res = await fetch("/api/routine", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(collectUserInput())
    });
    routineJSON = await res.json();
    renderRoutineCards(routineJSON.schedule);
    localStorage.setItem("ai_routine_v083", JSON.stringify(routineJSON));
    showStep(3);
    speak("맞춤 루틴이 준비됐습니다. 시작할 요일을 선택하세요.");
  } catch (e) {
    alert("루틴 생성 실패: " + e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "AI 루틴 추천받기 & 코칭 시작";
  }
}

// ✅ 루틴 카드 표시
function renderRoutineCards(schedule) {
  const wrap = document.getElementById("routineCards");
  wrap.innerHTML = "";
  const days = ["mon","tue","wed","thu","fri","sat","sun"];
  const label = { mon: "월", tue: "화", wed: "수", thu: "목", fri: "금", sat: "토", sun: "일" };
  days.forEach(d => {
    const list = schedule[d] || [];
    const div = document.createElement("div");
    div.className = "routine-card";
    div.innerHTML = `
      <h3>${label[d]}요일</h3>
      ${list.length ? list.map(x=>`<div>${x.name} (${x.sets}세트×${x.reps}회)</div>`).join("") : `<div class="rest-day">휴식일 💤</div>`}
      ${list.length ? `<button data-day="${d}" class="start-btn">바로 시작</button>` : ""}
    `;
    wrap.appendChild(div);
  });
  wrap.querySelectorAll(".start-btn").forEach(b => b.onclick = e => startSessionForDay(e.target.dataset.day));
}

// ✅ 세션 시작
function startSessionForDay(day) {
  const today = routineJSON.schedule[day] || [];
  localStorage.setItem("currentSession", JSON.stringify({ day, list: today }));
  showStep(4);
  startCamera().then(() => bootCoach(today));
}

function showStep(n) {
  ["#step1","#step2","#step3","#sessionArea"].forEach(sel=>document.querySelector(sel)?.classList.add("hidden"));
  document.querySelector(`#step${n}`)?.classList.remove("hidden");
  if(n===4)document.getElementById("sessionArea").classList.remove("hidden");
}

// ---- 카메라 + PoseGuide ----
const Alias = {
  squat:["스쿼트","백 스쿼트","고블렛"],
  pushup:["푸쉬업","팔굽혀펴기"],
  hip_hinge:["데드리프트","힙힌지"],
  plank:["플랭크"],
  lunge:["런지","워킹","리버스"]
};

function normalizeExercise(name=""){name=name.toLowerCase();for(const k in Alias){if(Alias[k].some(x=>name.includes(x)))return k;}return "generic";}

const PoseGuide={
  squat:p=>{const a=angle(p.hip,p.knee,p.ankle);if(a<70)return["너무 깊어요. 무릎 보호!","warn"];if(a>160)return["조금 더 내려가세요.","info"];return["좋아요! 중심 유지.","ok"];},
  pushup:p=>{const a=angle(p.shoulder,p.elbow,p.wrist);if(a<60)return["너무 낮아요. 코어 유지!","warn"];if(a>175)return["너무 위예요.","info"];return["좋아요! 일정한 속도.","ok"];},
  hip_hinge:p=>{const a=angle(p.shoulder,p.hip,p.knee);if(a<80)return["허리가 굽었어요!","alert"];return["좋아요. 엉덩이 뒤로.","ok"];},
  plank:p=>{const a=angle(p.shoulder,p.hip,p.ankle);if(a<160)return["허리 처짐! 복부 힘!","alert"];return["체간 유지 잘되고 있어요.","ok"];},
  lunge:p=>{const a=angle(p.hip,p.knee,p.ankle);if(a<80)return["무릎 굽힘 주의!","warn"];return["균형 좋아요.","ok"];},
  generic:p=>["자세 안정 유지.","info"]
};

function angle(a,b,c){if(!a||!b||!c)return 180;const abx=b.x-a.x,aby=b.y-a.y,cbx=b.x-c.x,cby=b.y-c.y;const dot=abx*cbx+aby*cby;const m1=Math.hypot(abx,aby),m2=Math.hypot(cbx,cby);return Math.acos(Math.max(-1,Math.min(1,dot/(m1*m2))))*180/Math.PI;}

// ✅ MoveNet 초기화 (WASM fallback 포함)
async function startCamera(){
  video=document.getElementById("video");
  overlay=document.getElementById("overlay");
  ctx=overlay.getContext("2d");

  try{
    const s=await navigator.mediaDevices.getUserMedia({video:true});
    video.srcObject=s;
    await video.play();
  }catch(e){
    alert("카메라 권한이 필요합니다.");
    console.error("❌ Camera error:",e);
    return;
  }

  await new Promise(r=>video.onloadedmetadata=r);
  overlay.width=video.videoWidth||640;
  overlay.height=video.videoHeight||480;
  console.log("🎥 Video ready:",overlay.width,overlay.height);

  // ✅ 백엔드 설정 (WASM fallback)
  try{
    await tf.ready();
    const backend=tf.getBackend();
    console.log("🧠 TensorFlow backend:",backend);
    if(backend!=="webgl"){
      await tf.setBackend("wasm");
      await tf.ready();
      console.log("🔁 Backend switched to WASM");
    }
  }catch(err){
    console.error("⚠️ TensorFlow backend init failed:",err);
  }

  // ✅ MoveNet 로드
  const model=poseDetection.SupportedModels.MoveNet;
  try{
    detector=await poseDetection.createDetector(model,{
      modelType:poseDetection.movenet.modelType.SINGLEPOSE_LIGHTNING,
      enableSmoothing:true
    });
    console.log("✅ MoveNet loaded successfully");
  }catch(e){
    console.error("❌ MoveNet load failed:",e);
    alert("AI 포즈 인식 모델 로딩 실패");
    return;
  }

  console.log("🚀 Pose detection ready");
}

// ✅ 루프
async function coachLoop(exName){
  if(!detector||paused)return;
  let poses;
  try{poses=await detector.estimatePoses(video);}catch(e){console.error("❌ Pose error:",e);return requestAnimationFrame(()=>coachLoop(exName));}
  const p=poses[0];
  if(!p||!p.keypoints){console.warn("⚠️ No pose");return requestAnimationFrame(()=>coachLoop(exName));}

  ctx.clearRect(0,0,overlay.width,overlay.height);
  p.keypoints.forEach(k=>{if(k.score>0.4){ctx.beginPath();ctx.arc(k.x,k.y,4,0,2*Math.PI);ctx.fillStyle="#22c55e";ctx.fill();}});
  
  const kp={};p.keypoints.forEach(k=>kp[k.name]={x:k.x,y:k.y,score:k.score});
  const guide=PoseGuide[normalizeExercise(exName)]||PoseGuide.generic;
  const [msg,lvl]=guide({
    shoulder:kp["left_shoulder"]||kp["right_shoulder"],
    elbow:kp["left_elbow"]||kp["right_elbow"],
    wrist:kp["left_wrist"]||kp["right_wrist"],
    hip:kp["left_hip"]||kp["right_hip"],
    knee:kp["left_knee"]||kp["right_knee"],
    ankle:kp["left_ankle"]||kp["right_ankle"]
  });

  const fb=document.getElementById("feedback");
  fb.textContent=msg;
  fb.className=`feedback ${lvl}`;
  if(lvl!=="ok")speakOnce(msg);
  rafId=requestAnimationFrame(()=>coachLoop(exName));
}

function bootCoach(list){
  const first=list[0];
  if(!first){showFeedback("휴식일입니다.");return;}
  showFeedback(`${first.name} 시작!`);
  speak(`${first.name} 자세를 인식합니다.`);
  coachLoop(first.name);
}

function showFeedback(msg){
  const fb=document.getElementById("feedback");
  fb.textContent=msg;
}

// ✅ 음성 피드백 안정화 (모바일 정책 대응)
function speakOnce(msg){
  const u=new SpeechSynthesisUtterance(msg);
  u.lang="ko-KR";u.rate=1;
  window.speechSynthesis.cancel(); // 중복 제거
  window.speechSynthesis.speak(u);
}

function speak(msg){
  const u=new SpeechSynthesisUtterance(msg);
  u.lang="ko-KR";u.rate=1;
  try{window.speechSynthesis.speak(u);}catch(e){console.warn("🔇 Speech blocked");}
}
