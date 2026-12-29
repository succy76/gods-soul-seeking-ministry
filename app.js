const config = window.CHURCH_SUPABASE_CONFIG || {};
const setupNotice = document.getElementById("setupNotice");
const statusBox = document.getElementById("appStatus");
const phoneForm = document.getElementById("phoneForm");
const codeForm = document.getElementById("codeForm");
const phoneInput = document.getElementById("phoneNumber");
const codeInput = document.getElementById("smsCode");
const sendCodeButton = document.getElementById("sendCodeButton");
const memberArea = document.getElementById("memberArea");
const adminArea = document.getElementById("adminArea");
const materialsHost = document.getElementById("memberMaterials");
const BUCKET = "church-materials";

let supabase;
let pendingPhone = "";
let currentMember = null;
let currentMaterials = [];
let currentFilter = "all";

document.getElementById("currentYear").textContent = new Date().getFullYear();
document.getElementById("goToSignIn").addEventListener("click", () => {
  document.getElementById("signInCard").scrollIntoView({ behavior: "smooth", block: "center" });
  phoneInput.focus({ preventScroll: true });
});

function setStatus(message, kind = "info") {
  statusBox.textContent = message;
  statusBox.classList.toggle("error", kind === "error");
  statusBox.hidden = !message;
}

function setBusy(button, busy, busyText = "Please wait...") {
  if (busy) {
    button.dataset.idleText = button.textContent;
    button.textContent = busyText;
    button.disabled = true;
  } else {
    button.textContent = button.dataset.idleText || button.textContent;
    button.disabled = false;
  }
}

function normalizePhone(phone) {
  return phone.trim().replace(/[\s().-]/g, "");
}

function isValidPhone(phone) {
  return /^\+[1-9]\d{7,14}$/.test(phone);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function formatDate(value, options = { dateStyle: "long" }) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, Number(value.slice(8, 10)))
    : new Date(value);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat(undefined, options).format(date);
}

async function showChurchStory() {
  if (!supabase) return;
  const { data, error } = await supabase.from("church_story").select("body").eq("id", "main").maybeSingle();
  if (error) {
    console.error("Could not load church story.", error.message);
    return;
  }
  if (data?.body?.trim()) document.getElementById("churchStory").textContent = data.body;
}

async function activateMember(user) {
  const { data: hasAccess, error: accessError } = await supabase.rpc("has_church_portal_access");
  if (accessError) {
    console.error("Could not confirm portal access.", accessError.message);
    await supabase.auth.signOut();
    setStatus("Could not confirm access. Check that the Supabase database setup has been completed.", "error");
    return;
  }
  if (!hasAccess) {
    await supabase.auth.signOut();
    setStatus("This phone number is not approved for the church portal. Please contact a ministry administrator.", "error");
    return;
  }

  const { data: isAdmin, error: roleError } = await supabase.rpc("is_church_admin");
  if (roleError) {
    console.error("Could not load account role.", roleError.message);
    await supabase.auth.signOut();
    setStatus("Could not load your account access. Please try signing in again.", "error");
    return;
  }

  currentMember = user;
  const { data: member, error: memberError } = await supabase
    .from("member_registry")
    .select("full_name")
    .eq("phone", user.phone)
    .eq("active", true)
    .maybeSingle();
  if (memberError) {
    console.error("Could not load member name.", memberError.message);
  }

  const name = member?.full_name || user.phone || "member";
  document.getElementById("memberGreeting").textContent = `Welcome, ${name}`;
  document.getElementById("signOutButton").hidden = false;
  document.getElementById("goToSignIn").hidden = true;
  document.querySelectorAll(".member-link").forEach(link => { link.hidden = false; });
  memberArea.hidden = false;
  document.getElementById("bible").hidden = false;
  adminArea.hidden = !isAdmin;
  document.getElementById("signInCard").hidden = true;
  setStatus("");

  if (isAdmin) {
    await Promise.all([loadAdminMembers(), loadAdminMaterials(), loadChurchStoryEditor()]);
  }
  await loadMemberMaterials();
}

function clearSignedInView() {
  currentMember = null;
  memberArea.hidden = true;
  document.getElementById("bible").hidden = true;
  adminArea.hidden = true;
  document.getElementById("signInCard").hidden = false;
  document.getElementById("signOutButton").hidden = true;
  document.getElementById("goToSignIn").hidden = false;
  document.querySelectorAll(".member-link").forEach(link => { link.hidden = true; });
}

function renderMaterials() {
  const materials = currentFilter === "all"
    ? currentMaterials
    : currentMaterials.filter(item => item.kind === currentFilter);
  if (!materials.length) {
    materialsHost.innerHTML = '<p class="empty-state">There are no published teachings or messages here yet. Please check again soon.</p>';
    return;
  }

  materialsHost.innerHTML = materials.map(item => `
    <article class="material-card">
      <span class="material-tag ${item.kind === "message" ? "message" : ""}">${item.kind === "message" ? "Church message" : "Sunday school"}</span>
      <h3>${escapeHtml(item.title)}</h3>
      <p class="material-meta">${escapeHtml(formatDate(item.service_date, { dateStyle: "long" }))}${item.scripture ? ` · ${escapeHtml(item.scripture)}` : ""}</p>
      ${item.description ? `<p class="muted">${escapeHtml(item.description)}</p>` : ""}
      <button class="button button-primary material-download" type="button" data-download-material="${escapeHtml(item.id)}">Download teaching PDF ↓</button>
    </article>
  `).join("");

  materialsHost.querySelectorAll("[data-download-material]").forEach(button => {
    button.addEventListener("click", () => downloadMaterial(button.dataset.downloadMaterial, button));
  });
}

async function loadMemberMaterials() {
  materialsHost.innerHTML = '<p class="empty-state">Loading your church library…</p>';
  const { data, error } = await supabase
    .from("materials")
    .select("id, kind, title, service_date, scripture, description, pdf_path, publish_at")
    .lte("publish_at", new Date().toISOString())
    .order("service_date", { ascending: false });
  if (error) {
    console.error("Could not load church materials.", error.message);
    materialsHost.innerHTML = '<p class="empty-state">We could not load the church library. Please try again shortly.</p>';
    return;
  }
  currentMaterials = data || [];
  renderMaterials();
}

async function downloadMaterial(id, button) {
  const material = currentMaterials.find(item => item.id === id);
  if (!material) return;
  setBusy(button, true, "Preparing PDF…");
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(material.pdf_path, 300, {
    download: `${material.title.replace(/[^a-z0-9_-]+/gi, "-")}.pdf`
  });
  setBusy(button, false);
  if (error) {
    console.error("Could not prepare lesson download.", error.message);
    setStatus("The PDF could not be downloaded. Please try again.", "error");
    return;
  }
  const link = document.createElement("a");
  link.href = data.signedUrl;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.click();
}

async function loadAdminMembers() {
  const host = document.getElementById("adminMembers");
  const { data, error } = await supabase
    .from("member_registry")
    .select("id, full_name, phone, active")
    .order("full_name");
  if (error) {
    console.error("Could not load member registry.", error.message);
    host.innerHTML = '<p class="empty-state">Could not load the member list.</p>';
    return;
  }
  host.innerHTML = (data || []).length ? data.map(member => `
    <div class="admin-list-row">
      <span><strong>${escapeHtml(member.full_name)}</strong><small>${escapeHtml(member.phone)} · ${member.active ? "Approved" : "Access paused"}</small></span>
      <button class="small-button" type="button" data-member-id="${escapeHtml(member.id)}" data-active="${member.active}">${member.active ? "Pause access" : "Restore access"}</button>
    </div>
  `).join("") : '<p class="empty-state">No members have been registered yet.</p>';

  host.querySelectorAll("[data-member-id]").forEach(button => button.addEventListener("click", () => {
    toggleMember(button.dataset.memberId, button.dataset.active !== "true", button);
  }));
}

async function toggleMember(id, active, button) {
  setBusy(button, true, "Saving…");
  const { error } = await supabase.from("member_registry").update({ active }).eq("id", id);
  if (error) {
    console.error("Could not update member access.", error.message);
    setBusy(button, false);
    setStatus("Could not update this member's access. Please try again.", "error");
    return;
  }
  setStatus(active ? "Member access restored." : "Member access paused.");
  await loadAdminMembers();
}

async function loadAdminMaterials() {
  const host = document.getElementById("adminMaterials");
  const { data, error } = await supabase
    .from("materials")
    .select("id, kind, title, service_date, publish_at, pdf_path")
    .order("publish_at", { ascending: false });
  if (error) {
    console.error("Could not load admin materials.", error.message);
    host.innerHTML = '<p class="empty-state">Could not load the publishing schedule.</p>';
    return;
  }
  host.innerHTML = (data || []).map(item => `
    <div class="admin-list-row">
      <span><strong>${escapeHtml(item.title)}</strong><small>${item.kind === "message" ? "Message" : "Sunday school"} · available ${escapeHtml(formatDate(item.publish_at, { dateStyle: "medium", timeStyle: "short" }))}</small></span>
      <button class="small-button" type="button" data-delete-material="${escapeHtml(item.id)}" data-pdf-path="${escapeHtml(item.pdf_path || "")}">Remove</button>
    </div>
  `).join("") || '<p class="empty-state">No teachings or messages have been added yet.</p>';
  host.querySelectorAll("[data-delete-material]").forEach(button => button.addEventListener("click", () => {
    deleteMaterial(button.dataset.deleteMaterial, button.dataset.pdfPath, button);
  }));
}

async function deleteMaterial(id, path, button) {
  if (!window.confirm("Remove this teaching or message from the church library?")) return;
  setBusy(button, true, "Removing…");
  const { error: rowError } = await supabase.from("materials").delete().eq("id", id);
  if (rowError) {
    console.error("Could not remove church material.", rowError.message);
    setBusy(button, false);
    setStatus("Could not remove this material. Please try again.", "error");
    return;
  }
  if (path) {
    const { error: fileError } = await supabase.storage.from(BUCKET).remove([path]);
    if (fileError) console.error("Material was removed, but its PDF could not be deleted.", fileError.message);
  }
  setStatus("Teaching or message removed.");
  await Promise.all([loadAdminMaterials(), loadMemberMaterials()]);
}

async function loadChurchStoryEditor() {
  const { data, error } = await supabase.from("church_story").select("body").eq("id", "main").maybeSingle();
  if (error) {
    console.error("Could not load editable church story.", error.message);
    setStatus("Could not load the church story. Check the Supabase setup.", "error");
    return;
  }
  document.getElementById("storyEditor").value = data?.body || "";
}

document.getElementById("phoneForm").addEventListener("submit", async event => {
  event.preventDefault();
  const phone = normalizePhone(phoneInput.value);
  if (!isValidPhone(phone)) {
    setStatus("Enter the phone number with its country code, for example +15551234567.", "error");
    return;
  }
  setBusy(sendCodeButton, true, "Sending code…");
  const { data, error } = await supabase.functions.invoke("request-member-otp", { body: { phone } });
  setBusy(sendCodeButton, false);
  if (error || data?.error) {
    console.error("Could not request member sign-in.", error?.message || data?.error);
    setStatus(data?.error || "Could not send a sign-in code. Please try again.", "error");
    return;
  }
  pendingPhone = phone;
  phoneForm.hidden = true;
  codeForm.hidden = false;
  codeInput.focus();
  setStatus("If this number is registered, a sign-in code will arrive by text.");
});

document.getElementById("codeForm").addEventListener("submit", async event => {
  event.preventDefault();
  const token = codeInput.value.trim();
  if (!pendingPhone || !/^\d{4,8}$/.test(token)) {
    setStatus("Enter the verification code from your text message.", "error");
    return;
  }
  const button = codeForm.querySelector('button[type="submit"]');
  setBusy(button, true, "Verifying…");
  const { data, error } = await supabase.auth.verifyOtp({ phone: pendingPhone, token, type: "sms" });
  setBusy(button, false);
  if (error || !data.user) {
    console.error("SMS verification failed.", error?.message);
    setStatus("That code could not be verified. Check it and try again.", "error");
    return;
  }
  codeForm.hidden = true;
  phoneForm.hidden = false;
  codeInput.value = "";
  await activateMember(data.user);
});

document.getElementById("changePhoneButton").addEventListener("click", () => {
  pendingPhone = "";
  codeInput.value = "";
  codeForm.hidden = true;
  phoneForm.hidden = false;
  setStatus("");
  phoneInput.focus();
});

document.getElementById("signOutButton").addEventListener("click", async () => {
  const { error } = await supabase.auth.signOut();
  if (error) {
    console.error("Could not sign out.", error.message);
    setStatus("Could not sign out. Please try again.", "error");
    return;
  }
  clearSignedInView();
  setStatus("You are signed out.");
});

document.querySelectorAll("[data-kind]").forEach(button => button.addEventListener("click", () => {
  currentFilter = button.dataset.kind;
  document.querySelectorAll("[data-kind]").forEach(filter => filter.classList.toggle("active", filter === button));
  renderMaterials();
}));

document.getElementById("memberForm").addEventListener("submit", async event => {
  event.preventDefault();
  const name = document.getElementById("memberName").value.trim();
  const phone = normalizePhone(document.getElementById("memberPhone").value);
  if (!isValidPhone(phone)) {
    setStatus("Member phone numbers must be in E.164 format, such as +15551234567.", "error");
    return;
  }
  const button = event.currentTarget.querySelector('button[type="submit"]');
  setBusy(button, true, "Adding member…");
  const { error } = await supabase.from("member_registry").insert({
    full_name: name,
    phone,
    created_by: currentMember.id,
  });
  setBusy(button, false);
  if (error) {
    console.error("Could not register member.", error.message);
    setStatus(error.code === "23505" ? "That phone number is already registered." : "Could not register this member. Check the number and try again.", "error");
    return;
  }
  event.currentTarget.reset();
  setStatus(`${name} is now approved to sign in.`);
  await loadAdminMembers();
});

document.getElementById("materialForm").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const file = document.getElementById("materialPdf").files[0];
  if (!file || file.size > 20 * 1024 * 1024 || !(file.type === "application/pdf" || /\.pdf$/i.test(file.name))) {
    setStatus("Choose a PDF file that is no larger than 20 MB.", "error");
    return;
  }
  const signature = await file.slice(0, 5).text();
  if (signature !== "%PDF-") {
    setStatus("The selected file does not appear to be a valid PDF.", "error");
    return;
  }

  const button = form.querySelector('button[type="submit"]');
  setBusy(button, true, "Uploading PDF…");
  const kind = document.getElementById("materialKind").value;
  const serviceDate = document.getElementById("serviceDate").value;
  const path = `${kind}/${serviceDate}/${crypto.randomUUID()}.pdf`;
  const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, file, {
    contentType: "application/pdf",
    upsert: false,
  });
  if (uploadError) {
    console.error("Could not upload church PDF.", uploadError.message);
    setBusy(button, false);
    setStatus("The PDF could not be uploaded. Please try again.", "error");
    return;
  }

  const scheduledValue = document.getElementById("publishAt").value;
  const publishAt = scheduledValue ? new Date(scheduledValue).toISOString() : new Date().toISOString();
  const { error: insertError } = await supabase.from("materials").insert({
    kind,
    title: document.getElementById("materialTitle").value.trim(),
    service_date: serviceDate,
    scripture: document.getElementById("materialScripture").value.trim(),
    description: document.getElementById("materialDescription").value.trim(),
    pdf_path: path,
    publish_at: publishAt,
    created_by: currentMember.id,
  });
  if (insertError) {
    console.error("Could not save church material.", insertError.message);
    const { error: cleanupError } = await supabase.storage.from(BUCKET).remove([path]);
    if (cleanupError) console.error("Could not remove an unlinked uploaded PDF.", cleanupError.message);
    setBusy(button, false);
    setStatus("The PDF uploaded, but its lesson details could not be saved. Please try again.", "error");
    return;
  }

  setBusy(button, false);
  form.reset();
  setStatus(publishAt > new Date().toISOString() ? "Teaching saved and scheduled." : "Teaching uploaded and published.");
  await Promise.all([loadAdminMaterials(), loadMemberMaterials()]);
});

document.getElementById("storyForm").addEventListener("submit", async event => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('button[type="submit"]');
  setBusy(button, true, "Saving story…");
  const { error } = await supabase.from("church_story").upsert({
    id: "main",
    body: document.getElementById("storyEditor").value.trim(),
    updated_at: new Date().toISOString(),
    updated_by: currentMember.id,
  });
  setBusy(button, false);
  if (error) {
    console.error("Could not save church story.", error.message);
    setStatus("The church story could not be saved. Please try again.", "error");
    return;
  }
  document.getElementById("churchStory").textContent = document.getElementById("storyEditor").value.trim();
  setStatus("Church story saved and published on the homepage.");
});

async function initialize() {
  const isConfigured = typeof config.url === "string"
    && /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(config.url)
    && typeof config.anonKey === "string"
    && config.anonKey.length > 30
    && !config.anonKey.includes("YOUR_");
  if (!isConfigured) {
    setupNotice.hidden = false;
    sendCodeButton.disabled = true;
    await showChurchStory();
    return;
  }

  try {
    const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/+esm");
    supabase = createClient(config.url, config.anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
    await showChurchStory();
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (data.session?.user) await activateMember(data.session.user);
  } catch (error) {
    console.error("Could not initialize Supabase.", error.message);
    setupNotice.hidden = false;
    setStatus("Could not connect to the member portal. Check the Supabase URL, public key, and setup steps.", "error");
  }
}

initialize();
