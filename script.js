(() => {
  "use strict";

  const STORAGE_KEYS = {
    theme: "sp_theme",
    session: "sp_session",
    users: "sp_users",
    data: "sp_data", // per-user courses/tasks
  };

  const $ = (id) => document.getElementById(id);
  const nowYear = () => String(new Date().getFullYear());
  const uid = () => `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const fmtDate = (iso) => {
    if (!iso) return null;
    // iso date input uses YYYY-MM-DD
    const [y, m, da] = String(iso).split("-").map((x) => Number(x));
    if (!y || !m || !da) return null;
    return `${String(da).padStart(2, "0")}.${String(m).padStart(2, "0")}.${y}`;
  };
  const parseDateInput = (iso) => {
    if (!iso) return null;
    const [y, m, d] = String(iso).split("-").map((x) => Number(x));
    if (!y || !m || !d) return null;
    return new Date(y, m - 1, d);
  };
  const isOverdue = (task, ref = new Date()) => {
    if (task?.done) return false;
    if (!task?.deadline) return false;
    const due = parseDateInput(task.deadline);
    if (!due) return false;
    return startOfDay(due).getTime() < startOfDay(ref).getTime();
  };

  function getQueryParam(name) {
    try {
      const url = new URL(window.location.href);
      return url.searchParams.get(name);
    } catch {
      return null;
    }
  }

  function readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }

  function pct(done, total) {
    if (!total) return 0;
    return Math.round((done / total) * 100);
  }

  function setTheme(theme) {
    const t = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", t);
    localStorage.setItem(STORAGE_KEYS.theme, t);
    const btn = $("themeToggle");
    if (btn) btn.textContent = t === "dark" ? "🌙 Dark" : "☀️ Light";
  }

  function initTheme() {
    const saved = localStorage.getItem(STORAGE_KEYS.theme);
    if (saved === "light" || saved === "dark") setTheme(saved);
    else setTheme("dark");
    const btn = $("themeToggle");
    if (btn) {
      btn.addEventListener("click", () => {
        const current = document.documentElement.getAttribute("data-theme") || "dark";
        setTheme(current === "dark" ? "light" : "dark");
      });
    }
  }

  function toast(title, desc) {
    const wrap = $("toastWrap");
    if (!wrap) return;
    const el = document.createElement("div");
    el.className = "toast";
    el.innerHTML = `<p class="t-title"></p><p class="t-desc"></p>`;
    el.querySelector(".t-title").textContent = title;
    el.querySelector(".t-desc").textContent = desc;
    wrap.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateY(4px)";
      el.style.transition = "opacity .2s ease, transform .2s ease";
      setTimeout(() => el.remove(), 250);
    }, 2200);
  }

  function getSession() {
    return readJSON(STORAGE_KEYS.session, null);
  }

  function setSession(session) {
    if (session) writeJSON(STORAGE_KEYS.session, session);
    else localStorage.removeItem(STORAGE_KEYS.session);
  }

  function getUsers() {
    return readJSON(STORAGE_KEYS.users, []);
  }

  function setUsers(users) {
    writeJSON(STORAGE_KEYS.users, users);
  }

  function getAllData() {
    return readJSON(STORAGE_KEYS.data, {});
  }

  function setAllData(data) {
    writeJSON(STORAGE_KEYS.data, data);
  }

  function requireAuthIfNeeded() {
    const page = document.body?.getAttribute("data-page") || "";
    const session = getSession();
    const isAuthed = Boolean(session?.userId);

    // Hide/show nav items
    document.querySelectorAll("[data-auth='required']").forEach((el) => {
      el.classList.toggle("hide", !isAuthed);
    });
    document.querySelectorAll("[data-auth='guest']").forEach((el) => {
      el.classList.toggle("hide", isAuthed);
    });

    const logoutBtn = $("logoutBtn");
    if (logoutBtn) {
      logoutBtn.addEventListener("click", () => {
        setSession(null);
        toast("Logged out", "You have been logged out successfully.");
        window.location.href = page === "home" ? "./pages/login.html" : "../pages/login.html";
      });
    }

    if (page === "planner" && !isAuthed) {
      toast("Login required", "Please login to use the Planner.");
      window.location.href = "./login.html";
    }
  }

  // -----------------------------
  // Data model (per user)
  // -----------------------------
  function getUserData(userId) {
    const all = getAllData();
    if (!all[userId]) {
      all[userId] = { courses: [], selectedCourseId: null };
      setAllData(all);
    }
    const ud = all[userId];
    // Migration / defaults
    ud.courses = Array.isArray(ud.courses) ? ud.courses : [];
    for (const c of ud.courses) {
      c.tasks = Array.isArray(c.tasks) ? c.tasks : [];
      c.notes = Array.isArray(c.notes) ? c.notes : [];
      for (const t of c.tasks) {
        if (typeof t.done !== "boolean") t.done = false;
        if (!t.priority) t.priority = "medium";
        if (!("deadline" in t)) t.deadline = null;
        if (!("createdAt" in t)) t.createdAt = Date.now();
        if (!("completedAt" in t)) t.completedAt = t.done ? Date.now() : null;
      }
      for (const n of c.notes) {
        if (!("deadline" in n)) n.deadline = null;
        if (!("files" in n)) n.files = [];
        if (!("createdAt" in n)) n.createdAt = Date.now();
      }
    }
    ud.selectedCourseId = ud.selectedCourseId || null;
    all[userId] = ud;
    setAllData(all);
    return ud;
  }

  function saveUserData(userId, userData) {
    const all = getAllData();
    all[userId] = userData;
    setAllData(all);
  }

  function computeTotals(userData) {
    const courses = userData.courses || [];
    let totalTasks = 0;
    let doneTasks = 0;
    for (const c of courses) {
      const tasks = c.tasks || [];
      totalTasks += tasks.length;
      doneTasks += tasks.filter((t) => t.done).length;
    }
    return { courses: courses.length, totalTasks, doneTasks, completion: pct(doneTasks, totalTasks) };
  }

  // -----------------------------
  // Home page stats
  // -----------------------------
  function initHome() {
    const page = document.body?.getAttribute("data-page");
    if (page !== "home") return;
    const y = $("year");
    if (y) y.textContent = nowYear();

    const session = getSession();
    if (!session?.userId) {
      const coursesEl = $("homeCourses");
      const tasksEl = $("homeTasks");
      const compEl = $("homeCompletion");
      if (coursesEl) coursesEl.textContent = "—";
      if (tasksEl) tasksEl.textContent = "—";
      if (compEl) compEl.textContent = "—";
      return;
    }

    const userData = getUserData(session.userId);
    const totals = computeTotals(userData);
    const coursesEl = $("homeCourses");
    const tasksEl = $("homeTasks");
    const compEl = $("homeCompletion");
    if (coursesEl) coursesEl.textContent = String(totals.courses);
    if (tasksEl) tasksEl.textContent = String(totals.totalTasks);
    if (compEl) compEl.textContent = `${totals.completion}%`;

    const quotes = ["Stay focused.", "You got this.", "Discipline > motivation.", "Small steps every day.", "Consistency wins."];
    const quoteBox = $("quoteBox");
    if (quoteBox) {
      const q = quotes[Math.floor(Math.random() * quotes.length)];
      quoteBox.textContent = `“${q}”`;
    }

    // Upcoming deadlines (next 7 days)
    const reminderList = $("homeReminderList");
    const reminderChip = $("reminderChip");
    if (reminderList && reminderChip) {
      reminderList.innerHTML = "";
      const today = startOfDay(new Date());
      const in7 = new Date(today);
      in7.setDate(in7.getDate() + 7);

      const upcoming = [];
      for (const c of userData.courses || []) {
        for (const t of c.tasks || []) {
          if (t.done || !t.deadline) continue;
          const due = parseDateInput(t.deadline);
          if (!due) continue;
          const d0 = startOfDay(due).getTime();
          if (d0 >= today.getTime() && d0 <= in7.getTime()) {
            upcoming.push({ courseName: c.name, task: t, dueMs: d0 });
          }
        }
      }
      upcoming.sort((a, b) => a.dueMs - b.dueMs);
      reminderChip.textContent = `${upcoming.length} upcoming (7 days)`;

      const shown = upcoming.slice(0, 5);
      if (!shown.length) {
        const empty = document.createElement("div");
        empty.className = "chip";
        empty.textContent = "No upcoming deadlines. You’re on track.";
        reminderList.appendChild(empty);
      } else {
        for (const it of shown) {
          const li = document.createElement("li");
          li.className = `task${isOverdue(it.task) ? " overdue" : ""}`;
          li.innerHTML = `
            <div class="checkbox" data-checked="false" aria-hidden="true"></div>
            <div>
              <div class="task-title"></div>
              <div class="meta"></div>
              <div class="tags"></div>
            </div>
            <div class="task-actions"></div>
          `;
          li.querySelector(".task-title").textContent = it.task.title;
          li.querySelector(".meta").textContent = `Course: ${it.courseName} • Deadline: ${fmtDate(it.task.deadline)}`;
          const tags = li.querySelector(".tags");
          const pr = document.createElement("span");
          pr.className = `tag priority-${it.task.priority || "medium"}`;
          pr.textContent = `Priority: ${it.task.priority || "medium"}`;
          tags.appendChild(pr);
          const openBtn = document.createElement("a");
          openBtn.className = "btn small";
          openBtn.textContent = "Open";
          openBtn.href = "./pages/planner.html";
          li.querySelector(".task-actions").appendChild(openBtn);
          reminderList.appendChild(li);
        }
      }
    }
  }

  // -----------------------------
  // Login/Register
  // -----------------------------
  function initAuthForms() {
    const page = document.body?.getAttribute("data-page");
    if (page !== "login") return;
    const y = $("year");
    if (y) y.textContent = nowYear();

    const loginForm = $("loginForm");
    const registerForm = $("registerForm");

    if (registerForm) {
      registerForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const name = $("regName")?.value?.trim() || "";
        const email = $("regEmail")?.value?.trim().toLowerCase() || "";
        const password = $("regPassword")?.value || "";

        if (!name || !email || password.length < 4) {
          toast("Missing info", "Please fill in name, email, and a 4+ char password.");
          return;
        }

        const users = getUsers();
        const exists = users.some((u) => u.email === email);
        if (exists) {
          toast("Account exists", "This email is already registered. Please login.");
          return;
        }

        const newUser = { id: uid(), name, email, password };
        users.push(newUser);
        setUsers(users);

        // initialize data store
        getUserData(newUser.id);

        toast("Account created", "Now you can login with your email and password.");
        $("loginEmail").value = email;
        $("loginPassword").value = password;
      });
    }

    if (loginForm) {
      loginForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const email = $("loginEmail")?.value?.trim().toLowerCase() || "";
        const password = $("loginPassword")?.value || "";

        const users = getUsers();
        const user = users.find((u) => u.email === email && u.password === password);
        if (!user) {
          toast("Login failed", "Email or password is incorrect.");
          return;
        }

        setSession({ userId: user.id });
        toast("Welcome", `Logged in as ${user.name}. Redirecting to Planner...`);
        setTimeout(() => {
          window.location.href = "./planner.html";
        }, 450);
      });
    }
  }

  // -----------------------------
  // Planner page (courses + tasks)
  // -----------------------------
  function initPlanner() {
    const page = document.body?.getAttribute("data-page");
    if (page !== "planner") return;
    const y = $("year");
    if (y) y.textContent = nowYear();

    const session = getSession();
    if (!session?.userId) return; // route guard already handled

    const userId = session.userId;
    const users = getUsers();
    const user = users.find((u) => u.id === userId);

    const welcomeLine = $("welcomeLine");
    if (welcomeLine && user?.name) welcomeLine.textContent = `Welcome, ${user.name}. Manage your courses and tasks below.`;

    const els = {
      courseForm: $("courseForm"),
      courseName: $("courseName"),
      courseGoal: $("courseGoal"),
      courseList: $("courseList"),
      selectedCourseChip: $("selectedCourseChip"),
      courseProgressChip: $("courseProgressChip"),
      courseProgressFill: $("courseProgressFill"),
      taskForm: $("taskForm"),
      taskTitle: $("taskTitle"),
      taskCourseSelect: $("taskCourseSelect"),
      taskDeadline: $("taskDeadline"),
      taskPriority: $("taskPriority"),
      taskList: $("taskList"),
      addTaskBtn: $("addTaskBtn"),
      taskFilter: $("taskFilter"),
      taskSearch: $("taskSearch"),
      todayList: $("todayList"),
      todayChip: $("todayChip"),
      overallCompletion: $("overallCompletion"),
      overallProgressFill: $("overallProgressFill"),
      totalCourses: $("totalCourses"),
      totalTasks: $("totalTasks"),
      calPrev: $("calPrev"),
      calNext: $("calNext"),
      calToday: $("calToday"),
      calLabel: $("calLabel"),
      calGrid: $("calGrid"),
      calTaskList: $("calTaskList"),
      calSelectedChip: $("calSelectedChip"),
    };

    function load() {
      return getUserData(userId);
    }

    function save(userData) {
      saveUserData(userId, userData);
    }

    function selectedCourse(userData) {
      return (userData.courses || []).find((c) => c.id === userData.selectedCourseId) || null;
    }

    function gotoCourse(courseId) {
      window.location.href = `./course.html?courseId=${encodeURIComponent(courseId)}`;
    }

    function toIso(d) {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const da = String(d.getDate()).padStart(2, "0");
      return `${y}-${m}-${da}`;
    }

    let calMonth = new Date();
    calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth(), 1);
    let calSelected = null; // ISO date string

    function updateHeaderStats(userData) {
      const totals = computeTotals(userData);
      if (els.totalCourses) els.totalCourses.textContent = String(totals.courses);
      if (els.totalTasks) els.totalTasks.textContent = String(totals.totalTasks);
      if (els.overallCompletion) els.overallCompletion.textContent = `${totals.completion}%`;
      if (els.overallProgressFill) els.overallProgressFill.style.width = `${clamp(totals.completion, 0, 100)}%`;
    }

    function renderCourses(userData) {
      if (!els.courseList) return;
      els.courseList.innerHTML = "";

      const courses = userData.courses || [];
      if (!courses.length) {
        const empty = document.createElement("div");
        empty.className = "chip";
        empty.textContent = "No courses yet. Add your first course above.";
        els.courseList.appendChild(empty);
        return;
      }

      for (const course of courses) {
        const tasks = course.tasks || [];
        const done = tasks.filter((t) => t.done).length;
        const completion = pct(done, tasks.length);

        const row = document.createElement("li");
        row.className = "row";
        row.innerHTML = `
          <div>
            <div class="title"></div>
            <div class="meta"></div>
            <div class="progress" style="margin-top: 10px;"><div></div></div>
          </div>
          <div class="row-actions"></div>
        `;
        row.querySelector(".title").textContent = course.name;
        row.querySelector(".meta").textContent = `${course.goal ? `${course.goal} • ` : ""}${tasks.length} tasks • ${completion}% done`;
        row.querySelector(".progress > div").style.width = `${clamp(completion, 0, 100)}%`;

        const actions = row.querySelector(".row-actions");
        const openBtn = document.createElement("button");
        openBtn.className = "btn small";
        openBtn.type = "button";
        openBtn.textContent = "Open course";
        openBtn.addEventListener("click", () => {
          const ud = load();
          ud.selectedCourseId = course.id;
          save(ud);
          toast("Course opened", `Opening details for: ${course.name}`);
          gotoCourse(course.id);
        });

        const delBtn = document.createElement("button");
        delBtn.className = "btn small danger";
        delBtn.type = "button";
        delBtn.textContent = "Delete";
        delBtn.addEventListener("click", () => {
          const ud = load();
          ud.courses = (ud.courses || []).filter((c) => c.id !== course.id);
          if (ud.selectedCourseId === course.id) ud.selectedCourseId = ud.courses[0]?.id || null;
          save(ud);
          toast("Course deleted", `"${course.name}" removed.`);
          renderAll();
        });

        actions.appendChild(openBtn);
        actions.appendChild(delBtn);
        els.courseList.appendChild(row);
      }

      // populate planner-level task course selector
      if (els.taskCourseSelect) {
        els.taskCourseSelect.innerHTML = "<option value=''>Use selected course</option>" +
          courses.map((c) => `<option value="${c.id}">${c.name}</option>`).join("");
      }
    }

    function renderTasks(userData) {
      const course = selectedCourse(userData);
      if (els.taskList) els.taskList.innerHTML = "";

      // If there are no courses at all, don't allow adding tasks.
      if (!userData.courses || !userData.courses.length) {
        if (els.selectedCourseChip) els.selectedCourseChip.textContent = "No course selected";
        if (els.courseProgressChip) els.courseProgressChip.textContent = "Add a course to start adding tasks";
        if (els.courseProgressFill) els.courseProgressFill.style.width = "0%";
        if (els.addTaskBtn) els.addTaskBtn.disabled = true;
        if (els.taskTitle) els.taskTitle.disabled = true;
        return;
      }

      if (els.selectedCourseChip) els.selectedCourseChip.textContent = `Selected: ${course.name}`;
      if (els.addTaskBtn) els.addTaskBtn.disabled = false;
      if (els.taskTitle) els.taskTitle.disabled = false;

      const tasks = course.tasks || [];
      const done = tasks.filter((t) => t.done).length;
      const completion = pct(done, tasks.length);
      if (els.courseProgressChip) els.courseProgressChip.textContent = `${tasks.length} tasks • ${completion}% done`;
      if (els.courseProgressFill) els.courseProgressFill.style.width = `${clamp(completion, 0, 100)}%`;

      const filter = els.taskFilter?.value || "all";
      const q = (els.taskSearch?.value || "").trim().toLowerCase();
      const visible = tasks.filter((t) => {
        if (q && !String(t.title || "").toLowerCase().includes(q)) return false;
        if (filter === "pending") return !t.done;
        if (filter === "completed") return t.done;
        return true;
      });

      if (!visible.length) {
        const empty = document.createElement("div");
        empty.className = "chip";
        empty.textContent = filter === "all" ? "No tasks yet. Add one above." : "No tasks match this filter.";
        els.taskList?.appendChild(empty);
        return;
      }

      for (const task of visible) {
        const item = document.createElement("li");
        const overdue = isOverdue(task);
        item.className = `task${task.done ? " done" : ""}${overdue ? " overdue" : ""}`;
        item.innerHTML = `
          <button class="checkbox" type="button" aria-label="Toggle complete" data-checked="false"></button>
          <div>
            <div class="task-title"></div>
            <div class="meta"></div>
            <div class="tags"></div>
          </div>
          <div class="task-actions"></div>
        `;
        const checkbox = item.querySelector(".checkbox");
        checkbox.setAttribute("data-checked", task.done ? "true" : "false");

        item.querySelector(".task-title").textContent = task.title;
        const due = task.deadline ? `Deadline: ${fmtDate(task.deadline)}` : "No deadline";
        item.querySelector(".meta").textContent = task.done ? `Completed • ${due}` : `${overdue ? "Overdue" : "Pending"} • ${due}`;

        const tags = item.querySelector(".tags");
        const pr = document.createElement("span");
        pr.className = `tag priority-${task.priority || "medium"}`;
        pr.textContent = `Priority: ${task.priority || "medium"}`;
        tags.appendChild(pr);

        checkbox.addEventListener("click", () => {
          const ud = load();
          const c = selectedCourse(ud);
          if (!c) return;
          const t = (c.tasks || []).find((x) => x.id === task.id);
          if (!t) return;
          t.done = !t.done;
          t.completedAt = t.done ? Date.now() : null;
          save(ud);
          toast("Task updated", t.done ? "Marked as completed." : "Marked as pending.");
          renderAll();
        });

        const delBtn = document.createElement("button");
        delBtn.className = "btn small danger";
        delBtn.type = "button";
        delBtn.textContent = "Delete";
        delBtn.addEventListener("click", () => {
          const ud = load();
          const c = selectedCourse(ud);
          if (!c) return;
          c.tasks = (c.tasks || []).filter((x) => x.id !== task.id);
          save(ud);
          toast("Task deleted", `"${task.title}" removed.`);
          renderAll();
        });

        item.querySelector(".task-actions").appendChild(delBtn);
        els.taskList?.appendChild(item);
      }
    }

    function renderAll() {
      const ud = load();
      // Ensure a valid selected course if any courses exist
      if (ud.courses?.length && !ud.selectedCourseId) ud.selectedCourseId = ud.courses[0].id;
      if (ud.selectedCourseId && !(ud.courses || []).some((c) => c.id === ud.selectedCourseId)) {
        ud.selectedCourseId = ud.courses?.[0]?.id || null;
      }
      save(ud);
      updateHeaderStats(ud);
      renderCourses(ud);
      renderTasks(ud);
      renderToday(ud);
      renderCalendar(ud);
    }

    function renderCalendar(userData) {
      if (!els.calGrid || !els.calLabel) return;
      els.calGrid.innerHTML = "";

      const monthStart = new Date(calMonth.getFullYear(), calMonth.getMonth(), 1);
      const monthEnd = new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 0);
      const monthName = monthStart.toLocaleString(undefined, { month: "long", year: "numeric" });
      els.calLabel.textContent = monthName;

      // Build deadline counts for this month
      const counts = new Map(); // iso -> count
      const tasksForDate = new Map(); // iso -> [{courseId, courseName, task}]
      for (const c of userData.courses || []) {
        for (const t of c.tasks || []) {
          if (!t.deadline || t.done) continue;
          const due = parseDateInput(t.deadline);
          if (!due) continue;
          const iso = toIso(due);
          if (!counts.has(iso)) counts.set(iso, 0);
          counts.set(iso, counts.get(iso) + 1);
          if (!tasksForDate.has(iso)) tasksForDate.set(iso, []);
          tasksForDate.get(iso).push({ courseId: c.id, courseName: c.name, task: t });
        }
      }

      // Monday-first grid
      const jsDow = monthStart.getDay(); // 0 Sun ... 6 Sat
      const offset = (jsDow + 6) % 7; // 0 Monday ... 6 Sunday
      const firstGrid = new Date(monthStart);
      firstGrid.setDate(firstGrid.getDate() - offset);

      const totalCells = 42; // 6 weeks
      const todayIso = toIso(new Date());

      for (let i = 0; i < totalCells; i++) {
        const d = new Date(firstGrid);
        d.setDate(d.getDate() + i);
        const iso = toIso(d);

        const inMonth = d.getMonth() === monthStart.getMonth();
        const cell = document.createElement("button");
        cell.type = "button";
        cell.className = `cal-day${inMonth ? "" : " muted"}${iso === todayIso ? " today" : ""}`;
        cell.innerHTML = `<div class="n"></div><div class="b"><span></span><span class="badge hide"></span></div>`;
        cell.querySelector(".n").textContent = String(d.getDate());
        const badge = cell.querySelector(".badge");
        const c = counts.get(iso) || 0;
        if (c > 0) {
          badge.textContent = String(c);
          badge.classList.remove("hide");
          cell.querySelector(".b > span").textContent = "Due";
        } else {
          cell.querySelector(".b > span").textContent = "";
        }

        cell.addEventListener("click", () => {
          calSelected = iso;
          renderCalendarTaskList(tasksForDate.get(iso) || [], iso);
        });

        els.calGrid.appendChild(cell);
      }

      // Render selected list if selected date still in view
      if (calSelected) renderCalendarTaskList(tasksForDate.get(calSelected) || [], calSelected);
      else renderCalendarTaskList([], null);
    }

    function renderCalendarTaskList(items, iso) {
      if (!els.calTaskList || !els.calSelectedChip) return;
      els.calTaskList.innerHTML = "";
      if (!iso) {
        els.calSelectedChip.textContent = "Pick a day";
        const empty = document.createElement("div");
        empty.className = "chip";
        empty.textContent = "Select a date in the calendar to see due tasks.";
        els.calTaskList.appendChild(empty);
        return;
      }
      els.calSelectedChip.textContent = `Date: ${fmtDate(iso)}`;
      if (!items.length) {
        const empty = document.createElement("div");
        empty.className = "chip";
        empty.textContent = "No tasks due on this day.";
        els.calTaskList.appendChild(empty);
        return;
      }

      for (const it of items) {
        const li = document.createElement("li");
        li.className = `task${isOverdue(it.task) ? " overdue" : ""}`;
        li.innerHTML = `
          <div class="checkbox" data-checked="false" aria-hidden="true"></div>
          <div>
            <div class="task-title"></div>
            <div class="meta"></div>
            <div class="tags"></div>
          </div>
          <div class="task-actions"></div>
        `;
        li.querySelector(".task-title").textContent = it.task.title;
        li.querySelector(".meta").textContent = `Course: ${it.courseName} • Deadline: ${fmtDate(iso)}`;
        const tags = li.querySelector(".tags");
        const pr = document.createElement("span");
        pr.className = `tag priority-${it.task.priority || "medium"}`;
        pr.textContent = `Priority: ${it.task.priority || "medium"}`;
        tags.appendChild(pr);

        // enable checkbox toggle for calendar list
        const cb = li.querySelector('.checkbox');
        if (cb) {
          cb.addEventListener('click', () => {
            const ud = load();
            const course = (ud.courses || []).find((c) => c.id === it.courseId);
            if (!course) return;
            const t = (course.tasks || []).find((x) => x.id === it.task.id);
            if (!t) return;
            t.done = !t.done;
            t.completedAt = t.done ? Date.now() : null;
            save(ud);
            toast('Task updated', t.done ? 'Marked as completed.' : 'Marked as pending.');
            renderAll();
          });
        }

        const open = document.createElement("button");
        open.className = "btn small";
        open.type = "button";
        open.textContent = "Open course";
        open.addEventListener("click", () => gotoCourse(it.courseId));
        li.querySelector(".task-actions").appendChild(open);
        els.calTaskList.appendChild(li);
      }
    }

    function renderToday(userData) {
      if (!els.todayList) return;
      els.todayList.innerHTML = "";
      const todayIso = (() => {
        const d = new Date();
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, "0");
        const da = String(d.getDate()).padStart(2, "0");
        return `${y}-${m}-${da}`;
      })();

      const items = [];
      for (const c of userData.courses || []) {
        for (const t of c.tasks || []) {
          if (t.done) continue;
          if (t.deadline === todayIso) items.push({ courseName: c.name, task: t });
        }
      }

      if (els.todayChip) els.todayChip.textContent = `${items.length} due today`;

      if (!items.length) {
        const empty = document.createElement("div");
        empty.className = "chip";
        empty.textContent = "No tasks due today. Great job.";
        els.todayList.appendChild(empty);
        return;
      }

      for (const it of items) {
        const li = document.createElement("li");
        li.className = `task${isOverdue(it.task) ? " overdue" : ""}`;
        li.innerHTML = `
          <div class="checkbox" data-checked="false" aria-hidden="true"></div>
          <div>
            <div class="task-title"></div>
            <div class="meta"></div>
            <div class="tags"></div>
          </div>
          <div class="task-actions"></div>
        `;
        li.querySelector(".task-title").textContent = it.task.title;
        li.querySelector(".meta").textContent = `Course: ${it.courseName} • Deadline: ${fmtDate(it.task.deadline)}`;
        const tags = li.querySelector(".tags");
        const pr = document.createElement("span");
        pr.className = `tag priority-${it.task.priority || "medium"}`;
        pr.textContent = `Priority: ${it.task.priority || "medium"}`;
        tags.appendChild(pr);

        // checkbox toggle for today's list
        const cb = li.querySelector('.checkbox');
        if (cb) {
          cb.addEventListener('click', () => {
            const ud = load();
            const course = (ud.courses || []).find((c) => c.name === it.courseName);
            if (!course) return;
            const t = (course.tasks || []).find((x) => x.id === it.task.id);
            if (!t) return;
            t.done = !t.done;
            t.completedAt = t.done ? Date.now() : null;
            save(ud);
            toast('Task updated', t.done ? 'Marked as completed.' : 'Marked as pending.');
            renderAll();
          });
        }

        const openBtn = document.createElement("button");
        openBtn.className = "btn small";
        openBtn.type = "button";
        openBtn.textContent = "Open course";
        openBtn.addEventListener("click", () => {
          const ud = load();
          const course = (ud.courses || []).find((c) => c.name === it.courseName);
          if (course) gotoCourse(course.id);
        });
        li.querySelector(".task-actions").appendChild(openBtn);
        els.todayList.appendChild(li);
      }
    }

    // Events
    els.courseForm?.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = els.courseName?.value?.trim() || "";
      const goal = els.courseGoal?.value?.trim() || "";
      if (!name) return;

      const ud = load();
      const newCourse = { id: uid(), name, goal, tasks: [] };
      ud.courses = [newCourse, ...(ud.courses || [])];
      ud.selectedCourseId = newCourse.id;
      save(ud);

      els.courseName.value = "";
      els.courseGoal.value = "";
      toast("Course added", `"${newCourse.name}" created successfully.`);
      renderAll();
    });

    els.taskForm?.addEventListener("submit", (e) => {
      e.preventDefault();
      const title = els.taskTitle?.value?.trim() || "";
      if (!title) return;

      const ud = load();
      // If user selected a course from the planner task form, use it,
      // otherwise fall back to the currently selected course in state.
      const explicitCourseId = els.taskCourseSelect?.value || "";
      const targetCourseId = explicitCourseId || ud.selectedCourseId;
      const c = (ud.courses || []).find((x) => x.id === targetCourseId) || null;
      if (!c) {
        toast("Select a course", "Please select or open a course before adding tasks.");
        return;
      }
      const deadline = els.taskDeadline?.value || null;
      const priority = els.taskPriority?.value || "medium";
      c.tasks = [
        { id: uid(), title, done: false, deadline, priority, createdAt: Date.now(), completedAt: null },
        ...(c.tasks || []),
      ];
      save(ud);

      els.taskTitle.value = "";
      if (els.taskDeadline) els.taskDeadline.value = "";
      if (els.taskPriority) els.taskPriority.value = "medium";
      toast("Task added", "Task added successfully.");
      renderAll();
    });

    els.taskFilter?.addEventListener("change", () => renderAll());
    els.taskSearch?.addEventListener("input", () => renderAll());

    els.calPrev?.addEventListener("click", () => {
      calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() - 1, 1);
      renderAll();
    });
    els.calNext?.addEventListener("click", () => {
      calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1);
      renderAll();
    });
    els.calToday?.addEventListener("click", () => {
      const d = new Date();
      calMonth = new Date(d.getFullYear(), d.getMonth(), 1);
      calSelected = toIso(d);
      renderAll();
    });

    renderAll();
  }

  // -----------------------------
  // Course details page
  // -----------------------------
  function initCoursePage() {
    const page = document.body?.getAttribute("data-page");
    if (page !== "course") return;
    const y = $("year");
    if (y) y.textContent = nowYear();

    const session = getSession();
    if (!session?.userId) {
      toast("Login required", "Please login to view course details.");
      window.location.href = "./login.html";
      return;
    }

    const userId = session.userId;
    const courseId = getQueryParam("courseId");
    if (!courseId) {
      toast("Missing course", "No courseId provided.");
      window.location.href = "./planner.html";
      return;
    }

    const els = {
      courseTitle: $("courseTitle"),
      courseSubtitle: $("courseSubtitle"),
      courseGoalChip: $("courseGoalChip"),
      courseCompletion: $("courseCompletion"),
      courseProgressFill: $("courseProgressFill"),
      courseTasks: $("courseTasks"),
      courseOverdue: $("courseOverdue"),
      taskForm: $("taskForm"),
      taskTitle: $("taskTitle"),
      taskDeadline: $("taskDeadline"),
      taskPriority: $("taskPriority"),
      taskFilter: $("taskFilter"),
      taskSearch: $("taskSearch"),
      taskList: $("taskList"),
      noteForm: $("noteForm"),
      noteTitle: $("noteTitle"),
      noteBody: $("noteBody"),
      noteDeadline: $("noteDeadline"),
      noteFiles: $("noteFiles"),
      noteList: $("noteList"),
      dailyChart: $("dailyChart"),
      donutChart: $("donutChart"),
    };

    let dailyChart = null;
    let donutChart = null;

    function load() {
      return getUserData(userId);
    }
    function save(ud) {
      saveUserData(userId, ud);
    }
    function getCourse(ud) {
      return (ud.courses || []).find((c) => c.id === courseId) || null;
    }

    function computeCourseStats(course) {
      const tasks = course.tasks || [];
      const done = tasks.filter((t) => t.done).length;
      const overdue = tasks.filter((t) => isOverdue(t)).length;
      const completion = pct(done, tasks.length);
      return { total: tasks.length, done, overdue, completion };
    }

    function last7DaysCounts(tasks) {
      const today = startOfDay(new Date());
      const days = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(today);
        d.setDate(d.getDate() - i);
        days.push(d);
      }
      const labels = days.map((d) => `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}`);
      const counts = days.map((d) => {
        const s = startOfDay(d).getTime();
        const e = s + 24 * 60 * 60 * 1000;
        return (tasks || []).filter((t) => t.done && t.completedAt && t.completedAt >= s && t.completedAt < e).length;
      });
      return { labels, counts };
    }

    function renderCharts(course) {
      // Chart.js loaded via CDN on this page
      // eslint-disable-next-line no-undef
      const ChartRef = window.Chart;
      if (!ChartRef) return;

      const tasks = course.tasks || [];
      const done = tasks.filter((t) => t.done).length;
      const pending = tasks.length - done;
      const { labels, counts } = last7DaysCounts(tasks);

      if (els.dailyChart) {
        if (dailyChart) dailyChart.destroy();
        dailyChart = new ChartRef(els.dailyChart.getContext("2d"), {
          type: "bar",
          data: {
            labels,
            datasets: [
              {
                label: "Completed tasks",
                data: counts,
                backgroundColor: "rgba(124,58,237,0.65)",
                borderColor: "rgba(167,139,250,0.9)",
                borderWidth: 1,
                borderRadius: 8,
              },
            ],
          },
          options: {
            responsive: true,
            plugins: { legend: { display: false } },
            scales: {
              x: { grid: { display: false } },
              y: { beginAtZero: true, ticks: { precision: 0 } },
            },
          },
        });
      }

      if (els.donutChart) {
        if (donutChart) donutChart.destroy();
        donutChart = new ChartRef(els.donutChart.getContext("2d"), {
          type: "doughnut",
          data: {
            labels: ["Done", "Pending"],
            datasets: [
              {
                data: [done, pending],
                backgroundColor: ["rgba(34,197,94,0.75)", "rgba(239,68,68,0.25)"],
                borderColor: ["rgba(34,197,94,1)", "rgba(239,68,68,0.35)"],
                borderWidth: 1,
              },
            ],
          },
          options: { plugins: { legend: { position: "bottom" } } },
        });
      }
    }

    function renderTasks(course) {
      if (els.taskList) els.taskList.innerHTML = "";
      const tasks = course.tasks || [];
      const filter = els.taskFilter?.value || "all";
      const q = (els.taskSearch?.value || "").trim().toLowerCase();

      const visible = tasks.filter((t) => {
        if (q && !String(t.title || "").toLowerCase().includes(q)) return false;
        if (filter === "pending") return !t.done;
        if (filter === "completed") return t.done;
        if (filter === "overdue") return isOverdue(t);
        return true;
      });

      if (!visible.length) {
        const empty = document.createElement("div");
        empty.className = "chip";
        empty.textContent = "No tasks found.";
        els.taskList?.appendChild(empty);
        return;
      }

      for (const task of visible) {
        const overdue = isOverdue(task);
        const li = document.createElement("li");
        li.className = `task${task.done ? " done" : ""}${overdue ? " overdue" : ""}`;
        li.innerHTML = `
          <button class="checkbox" type="button" aria-label="Toggle complete" data-checked="false"></button>
          <div>
            <div class="task-title"></div>
            <div class="meta"></div>
            <div class="tags"></div>
          </div>
          <div class="task-actions"></div>
        `;
        const checkbox = li.querySelector(".checkbox");
        checkbox.setAttribute("data-checked", task.done ? "true" : "false");
        li.querySelector(".task-title").textContent = task.title;
        const due = task.deadline ? `Deadline: ${fmtDate(task.deadline)}` : "No deadline";
        li.querySelector(".meta").textContent = task.done ? `Completed • ${due}` : `${overdue ? "Overdue" : "Pending"} • ${due}`;
        const tags = li.querySelector(".tags");
        const pr = document.createElement("span");
        pr.className = `tag priority-${task.priority || "medium"}`;
        pr.textContent = `Priority: ${task.priority || "medium"}`;
        tags.appendChild(pr);

        checkbox.addEventListener("click", () => {
          const ud = load();
          const c = getCourse(ud);
          if (!c) return;
          const t = (c.tasks || []).find((x) => x.id === task.id);
          if (!t) return;
          t.done = !t.done;
          t.completedAt = t.done ? Date.now() : null;
          save(ud);
          toast("Task updated", t.done ? "Marked as completed." : "Marked as pending.");
          renderAll();
        });

        const delBtn = document.createElement("button");
        delBtn.className = "btn small danger";
        delBtn.type = "button";
        delBtn.textContent = "Delete";
        delBtn.addEventListener("click", () => {
          const ud = load();
          const c = getCourse(ud);
          if (!c) return;
          c.tasks = (c.tasks || []).filter((x) => x.id !== task.id);
          save(ud);
          toast("Task deleted", `"${task.title}" removed.`);
          renderAll();
        });

        li.querySelector(".task-actions").appendChild(delBtn);
        els.taskList?.appendChild(li);
      }
    }

    function renderNotes(course) {
      if (els.noteList) els.noteList.innerHTML = "";
      const notes = course.notes || [];
      if (!notes.length) {
        const empty = document.createElement("div");
        empty.className = "chip";
        empty.textContent = "No notes yet.";
        els.noteList?.appendChild(empty);
        return;
      }
      for (const note of notes) {
        const li = document.createElement("li");
        li.className = "row";
        li.innerHTML = `
          <div>
            <div class="title"></div>
            <div class="meta"></div>
            <div class="tags"></div>
          </div>
          <div class="row-actions"></div>
        `;
        li.querySelector(".title").textContent = note.title;
        li.querySelector(".meta").textContent = `${note.body}${note.deadline ? ` • Deadline: ${fmtDate(note.deadline)}` : ""}`;

        const tags = li.querySelector(".tags");
        const files = Array.isArray(note.files) ? note.files : [];
        if (files.length) {
          for (const f of files) {
            const a = document.createElement("a");
            a.className = "tag";
            a.href = f.dataUrl;
            a.download = f.name || "attachment";
            a.textContent = `📎 ${f.name || "file"}`;
            tags.appendChild(a);
          }
        }

        const del = document.createElement("button");
        del.className = "btn small danger";
        del.type = "button";
        del.textContent = "Delete";
        del.addEventListener("click", () => {
          const ud = load();
          const c = getCourse(ud);
          if (!c) return;
          c.notes = (c.notes || []).filter((n) => n.id !== note.id);
          save(ud);
          toast("Note deleted", `"${note.title}" removed.`);
          renderAll();
        });
        li.querySelector(".row-actions").appendChild(del);
        els.noteList?.appendChild(li);
      }
    }

    function renderHeader(course) {
      const stats = computeCourseStats(course);
      if (els.courseTitle) els.courseTitle.textContent = course.name;
      if (els.courseSubtitle) els.courseSubtitle.textContent = "Manage tasks, notes, deadlines and progress for this course.";
      if (els.courseGoalChip) els.courseGoalChip.textContent = `Weekly goal: ${course.goal || "—"}`;
      if (els.courseCompletion) els.courseCompletion.textContent = `${stats.completion}%`;
      if (els.courseProgressFill) els.courseProgressFill.style.width = `${clamp(stats.completion, 0, 100)}%`;
      if (els.courseTasks) els.courseTasks.textContent = String(stats.total);
      if (els.courseOverdue) els.courseOverdue.textContent = String(stats.overdue);
    }

    function renderAll() {
      const ud = load();
      const course = getCourse(ud);
      if (!course) {
        toast("Course not found", "This course may have been deleted.");
        window.location.href = "./planner.html";
        return;
      }
      ud.selectedCourseId = courseId;
      save(ud);
      renderHeader(course);
      renderTasks(course);
      renderNotes(course);
      renderCharts(course);
    }

    els.taskForm?.addEventListener("submit", (e) => {
      e.preventDefault();
      const title = els.taskTitle?.value?.trim() || "";
      if (!title) return;
      const deadline = els.taskDeadline?.value || null;
      const priority = els.taskPriority?.value || "medium";

      const ud = load();
      const course = getCourse(ud);
      if (!course) return;
      course.tasks = [
        { id: uid(), title, done: false, deadline, priority, createdAt: Date.now(), completedAt: null },
        ...(course.tasks || []),
      ];
      save(ud);
      if (els.taskTitle) els.taskTitle.value = "";
      if (els.taskDeadline) els.taskDeadline.value = "";
      if (els.taskPriority) els.taskPriority.value = "medium";
      toast("Task added", "Task added successfully.");
      renderAll();
    });
    els.taskFilter?.addEventListener("change", () => renderAll());
    els.taskSearch?.addEventListener("input", () => renderAll());

    els.noteForm?.addEventListener("submit", (e) => {
      e.preventDefault();
      const title = els.noteTitle?.value?.trim() || "";
      const body = els.noteBody?.value?.trim() || "";
      const deadline = els.noteDeadline?.value || null;
      if (!title || !body) return;

      const ud = load();
      const course = getCourse(ud);
      if (!course) return;

      const fileInput = els.noteFiles;
      const files = Array.from(fileInput?.files || []);
      const maxBytes = 900_000; // demo limit per file (LocalStorage friendly)
      const picked = files.slice(0, 3);

      const readAsDataUrl = (file) =>
        new Promise((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result));
          r.onerror = () => reject(new Error("read error"));
          r.readAsDataURL(file);
        });

      (async () => {
        const stored = [];
        for (const f of picked) {
          if (f.size > maxBytes) {
            toast("File too large", `${f.name} is too large for LocalStorage demo (max ~900KB).`);
            continue;
          }
          try {
            const dataUrl = await readAsDataUrl(f);
            stored.push({ name: f.name, type: f.type, size: f.size, dataUrl });
          } catch {
            toast("File error", `Could not attach: ${f.name}`);
          }
        }

        course.notes = [{ id: uid(), title, body, deadline, files: stored, createdAt: Date.now() }, ...(course.notes || [])];
        save(ud);
        if (els.noteTitle) els.noteTitle.value = "";
        if (els.noteBody) els.noteBody.value = "";
        if (els.noteDeadline) els.noteDeadline.value = "";
        if (els.noteFiles) els.noteFiles.value = "";
        toast("Note added", stored.length ? "Note + attachments saved." : "Note saved to this course.");
        renderAll();
      })();
    });

    renderAll();
  }

  // -----------------------------
  // Profile page
  // -----------------------------
  function initProfile() {
    const page = document.body?.getAttribute("data-page");
    if (page !== "profile") return;
    const y = $("year");
    if (y) y.textContent = nowYear();

    const session = getSession();
    if (!session?.userId) {
      toast("Login required", "Please login to view your profile.");
      window.location.href = "./login.html";
      return;
    }

    const userId = session.userId;
    const users = getUsers();
    const user = users.find((u) => u.id === userId);
    const ud = getUserData(userId);
    const totals = computeTotals(ud);

    const nameEl = $("profileName");
    const emailEl = $("profileEmail");
    const compEl = $("profileCompletion");
    if (nameEl) nameEl.textContent = user?.name || "—";
    if (emailEl) emailEl.textContent = user?.email || "—";
    if (compEl) compEl.textContent = `${totals.completion}%`;

    const exportBtn = $("exportBtn");
    const exportType = $("exportType");
    const importFile = $("importFile");
    const exportCourseSelect = $("exportCourseSelect");
    const notifBtn = $("notifBtn");

    if (notifBtn) {
      notifBtn.addEventListener("click", async () => {
        if (!("Notification" in window)) {
          toast("Not supported", "This browser does not support notifications.");
          return;
        }
        const perm = await Notification.requestPermission();
        toast("Notifications", `Permission: ${perm}`);
      });
    }

    if (exportBtn) {
      // populate export course selector
      const populateExportCourseSelect = () => {
        if (!exportCourseSelect) return;
        const opts = ["<option value=\"all\">All courses</option>"];
        for (const c of ud.courses || []) {
          opts.push(`<option value=\"${c.id}\">${c.name}</option>`);
        }
        exportCourseSelect.innerHTML = opts.join("");
      };
      populateExportCourseSelect();

      exportBtn.addEventListener("click", () => {
        const type = exportType?.value || "pdf";
        const safe = (user?.name || "user").toLowerCase().replaceAll(" ", "_");

        const selectedCourseId = exportCourseSelect?.value || "all";
        const rows = [];
        for (const c of ud.courses || []) {
          if (selectedCourseId !== "all" && c.id !== selectedCourseId) continue;
          for (const t of c.tasks || []) {
            rows.push({
              course: c.name,
              task: t.title,
              deadline: t.deadline || "",
              priority: t.priority || "medium",
              status: t.done ? "done" : "pending",
            });
          }
        }

        if (type === "excel") {
          const header = ["course", "task", "deadline", "priority", "status"];
          const csv = [
            header.join(","),
            ...rows.map((r) =>
              header
                .map((k) => `"${String(r[k]).replaceAll('"', '""')}"`)
                .join(",")
            ),
          ].join("\n");
          const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = `study-planner-${safe}.csv`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          toast("Exported", "Excel (CSV) downloaded.");
          return;
        }

        if (type === "word") {
          const html = `
            <html><head><meta charset="utf-8"><title>Study Planner Export</title></head>
            <body>
              <h1>Study Planner Export</h1>
              <p><strong>Name:</strong> ${user?.name || ""} &nbsp; <strong>Email:</strong> ${user?.email || ""}</p>
              <h2>Courses & Tasks</h2>
              <table border="1" cellpadding="6" cellspacing="0">
                <tr><th>Course</th><th>Task</th><th>Deadline</th><th>Priority</th><th>Status</th></tr>
                ${rows
                  .map(
                    (r) =>
                      `<tr><td>${r.course}</td><td>${r.task}</td><td>${r.deadline}</td><td>${r.priority}</td><td>${r.status}</td></tr>`
                  )
                  .join("")}
              </table>
            </body></html>
          `;
          const blob = new Blob([html], { type: "application/msword" });
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = `study-planner-${safe}.doc`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          toast("Exported", "Word (DOC) downloaded.");
          return;
        }

        // PDF: open a print-friendly window (user saves as PDF)
        const w = window.open("", "_blank");
        if (!w) {
          toast("Popup blocked", "Please allow popups to export PDF.");
          return;
        }
        w.document.write(`
          <html><head><meta charset="utf-8"><title>Study Planner PDF</title>
          <style>
            body{ font-family: Arial, sans-serif; padding: 18px; }
            h1{ margin:0 0 6px; }
            table{ width:100%; border-collapse: collapse; margin-top: 10px; }
            th,td{ border:1px solid #444; padding:6px; font-size: 12px; text-align:left; }
          </style>
          </head><body>
            <h1>Study Planner</h1>
            <div>${user?.name || ""} • ${user?.email || ""}</div>
            <div>Exported at: ${new Date().toLocaleString()}</div>
            <h2>Courses & Tasks</h2>
            <table>
              <tr><th>Course</th><th>Task</th><th>Deadline</th><th>Priority</th><th>Status</th></tr>
              ${rows
                .map(
                  (r) =>
                    `<tr><td>${r.course}</td><td>${r.task}</td><td>${r.deadline}</td><td>${r.priority}</td><td>${r.status}</td></tr>`
                )
                .join("")}
            </table>
          </body></html>
        `);
        w.document.close();
        w.focus();
        setTimeout(() => w.print(), 350);
        toast("PDF export", "Print dialog opened (Save as PDF).");
      });
    }

    if (importFile) {
      importFile.addEventListener("change", async () => {
        const files = Array.from(importFile.files || []);
        if (!files.length) return;

        // Attach uploaded files as a new note to the selected course (or first course).
        const selectedCourseId = exportCourseSelect?.value || "all";
        let targetCourse = null;
        if (selectedCourseId && selectedCourseId !== "all") {
          targetCourse = (ud.courses || []).find((c) => c.id === selectedCourseId) || null;
        } else {
          targetCourse = (ud.courses || [])[0] || null;
        }

        if (!targetCourse) {
          // create a container course for imported files
          const newCourse = { id: uid(), name: "Imported Files", goal: "", tasks: [], notes: [] };
          ud.courses = [newCourse, ...(ud.courses || [])];
          targetCourse = newCourse;
          // refresh export select so user can pick it later
          if (typeof populateExportCourseSelect === "function") populateExportCourseSelect();
        }

        const maxBytes = 1_500_000; // allow slightly larger files for profile import

        const readAsDataUrl = (file) =>
          new Promise((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(String(r.result));
            r.onerror = () => reject(new Error("read error"));
            r.readAsDataURL(file);
          });

        const stored = [];
        for (const f of files) {
          if (f.size > maxBytes) {
            toast("File too large", `${f.name} is too large to attach (max ~1.5MB).`);
            continue;
          }
          try {
            const dataUrl = await readAsDataUrl(f);
            stored.push({ name: f.name, type: f.type, size: f.size, dataUrl });
          } catch {
            toast("File error", `Could not attach: ${f.name}`);
          }
        }

        if (!stored.length) {
          toast("No files saved", "No valid files were attached.");
          importFile.value = "";
          return;
        }

        // Create a note with these files attached
        const note = { id: uid(), title: `Imported: ${stored[0].name}`, body: "", deadline: null, files: stored, createdAt: Date.now() };
        targetCourse.notes = [note, ...(targetCourse.notes || [])];
        saveUserData(userId, ud);

        toast("Files attached", `Added ${stored.length} file(s) to "${targetCourse.name}"`);
        importFile.value = "";
        renderAll();
      });
    }

    // Weekly chart (last 7 days, all courses)
    // eslint-disable-next-line no-undef
    const ChartRef = window.Chart;
    const canvas = $("weeklyChart");
    if (ChartRef && canvas) {
      const allTasks = (ud.courses || []).flatMap((c) => c.tasks || []);
      const today = startOfDay(new Date());
      const days = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(today);
        d.setDate(d.getDate() - i);
        days.push(d);
      }
      const labels = days.map((d) => `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}`);
      const counts = days.map((d) => {
        const s = startOfDay(d).getTime();
        const e = s + 24 * 60 * 60 * 1000;
        return allTasks.filter((t) => t.done && t.completedAt && t.completedAt >= s && t.completedAt < e).length;
      });

      new ChartRef(canvas.getContext("2d"), {
        type: "line",
        data: {
          labels,
          datasets: [
            {
              label: "Completed tasks",
              data: counts,
              borderColor: "rgba(167,139,250,0.95)",
              backgroundColor: "rgba(124,58,237,0.25)",
              tension: 0.35,
              fill: true,
              pointRadius: 3,
            },
          ],
        },
        options: {
          responsive: true,
          plugins: { legend: { display: false } },
          scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
        },
      });
    }
  }

  function initAbout() {
    const page = document.body?.getAttribute("data-page");
    if (page !== "about") return;
    const y = $("year");
    if (y) y.textContent = nowYear();
  }

  // Bootstrap
  document.addEventListener("DOMContentLoaded", () => {
    const y = $("year");
    if (y) y.textContent = nowYear();
    initTheme();
    requireAuthIfNeeded();
    initHome();
    initAuthForms();
    initPlanner();
    initCoursePage();
    initProfile();
    initAbout();
  });
})();