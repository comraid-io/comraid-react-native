package com.comraid.reactnative

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.comraid.android.ComRaid
import com.comraid.android.ComRaidConfiguration
import com.comraid.android.RemoteMessageAction
import com.comraid.android.RemoteMessageEvent
import com.comraid.android.listeners.InAppMessageHandle
import com.comraid.android.listeners.InAppMessageListener
import com.comraid.android.listeners.InAppMessagePresenter
import com.comraid.android.listeners.RemoteMessageListener
import com.comraid.android.listeners.TokenRefreshListener
import com.comraid.android.models.ComRaidNotification
import com.comraid.android.models.ComRaidNotificationAction
import com.comraid.android.models.ComRaidScheduleRequest
import com.comraid.android.models.CountdownStyle
import com.comraid.android.models.DeviceProperties
import com.comraid.android.models.FallbackPolicy
import com.comraid.android.models.InAppButton
import com.comraid.android.models.InAppMessage
import com.comraid.android.models.SchedulePrecision
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.modules.core.PermissionAwareActivity
import com.facebook.react.modules.core.PermissionListener
import java.util.concurrent.ConcurrentHashMap
import org.json.JSONArray
import org.json.JSONObject

class ComraidModule(private val reactContext: ReactApplicationContext) :
  NativeComraidSpec(reactContext), PermissionListener, ActivityEventListener, LifecycleEventListener {

  // Every caller waiting on the one permission prompt, guarded by [permissionLock].
  private val permissionPromises = mutableListOf<Promise>()
  private var promptShown = false
  private val permissionLock = Any()
  private val mainHandler = Handler(Looper.getMainLooper())
  private val activityWaitTimeout = Runnable { rejectWaitingForActivity() }
  private var listenersAttached = false

  /** Whether JavaScript has an `onMessage` handler. Guarded by [listenerLock], like [listenersAttached]. */
  private var foregroundHandlerRegistered = false
  private val listenerLock = Any()

  private val foregroundListener = RemoteMessageListener { event ->
    emit(EVENT_MESSAGE, remoteMessageMap(event))
  }
  private val backgroundListener = RemoteMessageListener { event ->
    emit(EVENT_BACKGROUND_MESSAGE, remoteMessageMap(event))
  }
  private val openedListener = RemoteMessageListener { event ->
    emit(EVENT_NOTIFICATION_OPENED, remoteMessageMap(event))
  }
  private val tokenListener = TokenRefreshListener { token ->
    emit(EVENT_TOKEN_REFRESH, Arguments.createMap().apply { putString("token", token) })
  }

  /** Handles for messages the JS presenter was asked to draw, until it reports them dismissed. */
  private val inAppHandles = ConcurrentHashMap<String, InAppMessageHandle>()

  private val inAppListener = object : InAppMessageListener {
    override fun willDisplay(message: InAppMessage) = emitInApp("willDisplay", message, null)
    override fun didDisplay(message: InAppMessage) = emitInApp("didDisplay", message, null)
    override fun willDismiss(message: InAppMessage) = emitInApp("willDismiss", message, null)
    override fun didDismiss(message: InAppMessage) = emitInApp("didDismiss", message, null)
    override fun didClick(message: InAppMessage, button: InAppButton) = emitInApp("didClick", message, button)
  }

  /** Hands each message to JS instead of drawing it; JS reports outcomes back by message id. */
  private val inAppPresenter = InAppMessagePresenter { message, handle, triggers ->
    inAppHandles[message.id] = handle
    emit(
      EVENT_IN_APP_PRESENT,
      Arguments.createMap().apply {
        putMap("message", inAppMessageMap(message))
        putMap("triggers", stringMap(triggers))
      },
    )
  }

  override fun initialize() {
    super.initialize()
    reactContext.addActivityEventListener(this)
    reactContext.addLifecycleEventListener(this)
    attachNativeListeners()
  }

  override fun invalidate() {
    reactContext.removeActivityEventListener(this)
    reactContext.removeLifecycleEventListener(this)
    mainHandler.removeCallbacks(activityWaitTimeout)
    detachNativeListeners()
    super.invalidate()
  }

  override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
    // No-op: ActivityEventListener requires both methods.
  }

  override fun onNewIntent(intent: Intent) {
    // Warm system-tray opens: Activity may already be running (singleTop / singleTask).
    reactContext.currentActivity?.intent = intent
    ComRaid.consumeLaunchIntent(intent, coldStart = false)
  }

  override fun configure(
    appId: String,
    apiBaseURL: String,
    apnsEnvironment: String,
    defaultChannelId: String,
    defaultChannelName: String,
    smallIconResourceName: String,
    storageSuiteName: String,
    displayForegroundNotifications: Boolean?,
    accentColor: String,
    promise: Promise,
  ) = resolve(promise) {
    require(appId.isNotBlank()) { "appId is required (cr_app_…)" }
    val metadata = reactContext.packageManager.getApplicationInfo(
      reactContext.packageName,
      PackageManager.GET_META_DATA,
    ).metaData
    val channelId = defaultChannelId.ifBlank {
      metadata?.getString(META_CHANNEL_ID) ?: "comraid.general"
    }
    val channelName = defaultChannelName.ifBlank {
      metadata?.getString(META_CHANNEL_NAME) ?: "General"
    }
    val channelImportance = metadata?.getString(META_CHANNEL_IMPORTANCE)?.takeIf { it.isNotBlank() } ?: "high"
    val channelSound = metadata?.getString(META_CHANNEL_SOUND)?.takeIf { it.isNotBlank() } ?: "default"
    val iconName = smallIconResourceName.ifBlank {
      metadata?.getString(META_SMALL_ICON) ?: "ic_launcher"
    }
    val icon = reactContext.resources.getIdentifier(iconName, "drawable", reactContext.packageName)
      .takeIf { it != 0 }
      ?: reactContext.resources.getIdentifier(iconName, "mipmap", reactContext.packageName)
    require(icon != 0) { "Android notification icon '$iconName' was not found" }
    val colorHex = accentColor.ifBlank { metadata?.getString(META_NOTIFICATION_COLOR).orEmpty() }.trim()
    val color = colorHex.takeIf { it.isNotEmpty() }?.let { hex ->
      runCatching { Color.parseColor(hex) }.getOrElse {
        throw IllegalArgumentException("Android accentColor '$hex' must be #RRGGBB or #AARRGGBB")
      }
    }
    ComRaid.configure(
      reactContext,
      ComRaidConfiguration(
        appId = appId.trim(),
        apiBaseUrl = apiBaseURL.ifBlank { ComRaidConfiguration.DEFAULT_API_BASE_URL },
        defaultChannelId = channelId,
        defaultChannelName = channelName,
        smallIconResourceId = icon,
        displayForegroundNotifications = displayForegroundNotifications,
        accentColor = color,
        defaultChannelImportance = channelImportance,
        defaultChannelSound = channelSound,
      ),
    )
    attachNativeListeners()
    // Cold-start: consume launcher extras once configure has a context.
    reactContext.currentActivity?.intent?.let { intent ->
      ComRaid.consumeLaunchIntent(intent, coldStart = true)
    }
    null
  }

  override fun getCapabilities(promise: Promise) = resolve(promise) {
    val value = ComRaid.capabilities(reactContext)
    val postNotificationsGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
      ContextCompat.checkSelfPermission(reactContext, Manifest.permission.POST_NOTIFICATIONS) ==
      PackageManager.PERMISSION_GRANTED
    Arguments.createMap().apply {
      putString("platform", "android")
      putBoolean("notificationsEnabled", value.notificationsEnabled)
      putString(
        "authorizationStatus",
        AuthorizationStatus.from(
          apiLevel = Build.VERSION.SDK_INT,
          postNotificationsGranted = postNotificationsGranted,
          notificationsEnabled = value.notificationsEnabled,
          hasRequestedPermission = hasRequestedPermission(),
        ),
      )
      putBoolean("exactAlarmsAvailable", value.exactAlarmsAvailable)
      putBoolean("liveActivitiesEnabled", false)
    }
  }

  override fun requestNotificationPermission(promise: Promise) {
    val notificationsEnabled = NotificationManagerCompat.from(reactContext).areNotificationsEnabled()
    val permissionGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
      ContextCompat.checkSelfPermission(reactContext, Manifest.permission.POST_NOTIFICATIONS) ==
      PackageManager.PERMISSION_GRANTED

    if (permissionGranted && notificationsEnabled) {
      promise.resolve(true)
      return
    }
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
      promise.resolve(false)
      return
    }
    val current = reactContext.getCurrentActivity()
    if (current != null && current !is PermissionAwareActivity) {
      promise.reject("NO_ACTIVITY", "The current Activity cannot request notification permission")
      return
    }
    // Join the prompt that is open or about to open: every caller gets the same answer.
    val firstWaiter = synchronized(permissionLock) {
      permissionPromises += promise
      permissionPromises.size == 1
    }
    if (firstWaiter) {
      // No screen yet (cold start): wait for one instead of failing, up to a limit.
      mainHandler.postDelayed(activityWaitTimeout, ACTIVITY_WAIT_MS)
    }
    promptWhenActivityIsReady()
  }

  /** Shows the system prompt as soon as a permission-capable Activity is on screen. */
  private fun promptWhenActivityIsReady() {
    val permissionAware = reactContext.getCurrentActivity() as? PermissionAwareActivity ?: return
    synchronized(permissionLock) {
      if (promptShown || permissionPromises.isEmpty()) return
      promptShown = true
    }
    mainHandler.removeCallbacks(activityWaitTimeout)
    markPermissionRequested()
    // Permission-only prompt: React Native already delivers this request code to the module.
    permissionAware.requestPermissions(
      arrayOf(Manifest.permission.POST_NOTIFICATIONS),
      PERMISSION_REQUEST_CODE,
      this,
    )
  }

  private fun rejectWaitingForActivity() {
    val waiting = synchronized(permissionLock) {
      if (promptShown) return
      permissionPromises.toList().also { permissionPromises.clear() }
    }
    waiting.forEach {
      it.reject("NO_ACTIVITY", "No foreground Activity appeared to request notification permission")
    }
  }

  override fun onHostResume() = promptWhenActivityIsReady()

  override fun onHostPause() {
    // Nothing to do: LifecycleEventListener requires all three methods.
  }

  override fun onHostDestroy() {
    // Nothing to do: LifecycleEventListener requires all three methods.
  }

  override fun registerSubscription(promise: Promise) {
    try {
      // Ticket 01 non-blocking API: work runs on the SDK executor; callback on main.
      ComRaid.register { result ->
        result.fold(
          onSuccess = { promise.resolve(null) },
          onFailure = { error -> promise.reject("COMRAID_ERROR", error.message, error) },
        )
      }
    } catch (error: Throwable) {
      promise.reject("COMRAID_ERROR", error.message, error)
    }
  }

  override fun login(externalUserId: String, jwt: String, promise: Promise) = resolve(promise) {
    ComRaid.login(
      externalUserId,
      jwt = jwt.takeIf { it.isNotBlank() },
    )
    null
  }

  override fun logout(promise: Promise) = resolve(promise) {
    ComRaid.logout()
    null
  }

  override fun optIn(promise: Promise) = resolve(promise) {
    ComRaid.optIn()
    null
  }

  override fun optOut(promise: Promise) = resolve(promise) {
    ComRaid.optOut()
    null
  }

  override fun setDeviceProperties(
    appVersion: String,
    model: String,
    osVersion: String,
    extrasJson: String,
    promise: Promise,
  ) = resolve(promise) {
    ComRaid.setDeviceProperties(
      DeviceProperties(
        appVersion = appVersion.takeIf { it.isNotBlank() },
        model = model.takeIf { it.isNotBlank() },
        osVersion = osVersion.takeIf { it.isNotBlank() },
        extras = jsonObjectToMap(JSONObject(extrasJson.ifBlank { "{}" })),
      ),
    )
    null
  }

  override fun setAttributes(attributesJson: String, promise: Promise) = resolve(promise) {
    val json = JSONObject(attributesJson)
    ComRaid.setAttributes(jsonObjectToMap(json))
    null
  }

  override fun acknowledgeDelivered(
    deliveryId: String,
    attributionToken: String,
    promise: Promise,
  ) = resolve(promise) {
    ComRaid.acknowledgeDelivered(deliveryId, attributionToken)
  }

  override fun acknowledgeOpened(
    deliveryId: String,
    attributionToken: String,
    actionId: String,
    promise: Promise,
  ) = resolve(promise) {
    ComRaid.acknowledgeOpened(
      deliveryId,
      attributionToken,
      actionId = actionId.takeIf { it.isNotBlank() },
    )
  }

  override fun flushAcks(promise: Promise) = resolve(promise) {
    ComRaid.flushAcks()
    null
  }

  override fun endActivity(id: String, promise: Promise) = resolve(promise) {
    ComRaid.endLiveActivity(id)
  }

  // An Android live update is always started by the server, so there is nothing to start here.
  override fun startActivity(
    id: String,
    type: String,
    attributes: ReadableMap,
    content: ReadableMap,
    staleDateMillis: Double,
    promise: Promise,
  ) = promise.resolve(null)

  override fun updateActivity(
    id: String,
    content: ReadableMap,
    staleDateMillis: Double,
    promise: Promise,
  ) = promise.resolve(false)

  override fun listActivities(promise: Promise) = resolve(promise) {
    Arguments.createArray().apply {
      ComRaid.liveActivities().forEach { activity ->
        pushMap(
          Arguments.createMap().apply {
            putString("id", activity.id)
            putString("type", activity.type)
          },
        )
      }
    }
  }

  override fun getToken(promise: Promise) = resolve(promise) {
    ComRaid.getToken()
  }

  override fun getInitialNotification(promise: Promise) = resolve(promise) {
    ComRaid.getInitialNotification()?.let { remoteMessageMap(it) }
  }

  override fun presentNotification(messageJson: String, promise: Promise) = resolve(promise) {
    ComRaid.presentNotification(parseRemoteMessage(messageJson))
    null
  }

  override fun setBackgroundHandlerRegistered(registered: Boolean, promise: Promise) = resolve(promise) {
    ComRaid.setBackgroundHandlerRegistered(registered)
    null
  }

  override fun setForegroundHandlerRegistered(registered: Boolean, promise: Promise) = resolve(promise) {
    synchronized(listenerLock) {
      foregroundHandlerRegistered = registered
      // A late call from a closed JavaScript side must not attach this module again.
      if (listenersAttached) ComRaid.addForegroundMessageListener(foregroundListener, registered)
    }
    null
  }

  // ---- In-app messages: thin forwards to the Android SDK ----

  override fun addTrigger(key: String, value: String, promise: Promise) = resolve(promise) {
    ComRaid.addTrigger(key, value)
    null
  }

  override fun addTriggers(triggersJson: String, promise: Promise) = resolve(promise) {
    val json = JSONObject(triggersJson)
    ComRaid.addTriggers(buildMap { json.keys().forEach { key -> put(key, json.getString(key)) } })
    null
  }

  override fun removeTrigger(key: String, promise: Promise) = resolve(promise) {
    ComRaid.removeTrigger(key)
    null
  }

  override fun clearTriggers(promise: Promise) = resolve(promise) {
    ComRaid.clearTriggers()
    null
  }

  override fun getTriggers(promise: Promise) = resolve(promise) {
    stringMap(ComRaid.getTriggers())
  }

  override fun setInAppMessagesPaused(paused: Boolean, promise: Promise) = resolve(promise) {
    ComRaid.setInAppMessagesPaused(paused)
    null
  }

  override fun isInAppMessagesPaused(promise: Promise) = resolve(promise) {
    ComRaid.isInAppMessagesPaused()
  }

  override fun optOutInApp(promise: Promise) = resolve(promise) {
    ComRaid.optOutInApp()
    null
  }

  override fun optInInApp(promise: Promise) = resolve(promise) {
    ComRaid.optInInApp()
    null
  }

  override fun setInAppMessagePresenterEnabled(enabled: Boolean, promise: Promise) = resolve(promise) {
    ComRaid.setInAppMessagePresenter(if (enabled) inAppPresenter else null)
    // Messages already handed to a presenter that is now gone will never be reported.
    if (!enabled) inAppHandles.clear()
    null
  }

  override fun inAppImpression(messageId: String, promise: Promise) = resolve(promise) {
    inAppHandles[messageId]?.impression()
    null
  }

  override fun inAppClicked(messageId: String, buttonId: String, promise: Promise) = resolve(promise) {
    inAppHandles[messageId]?.clicked(buttonId)
    null
  }

  override fun inAppDismissed(messageId: String, promise: Promise) = resolve(promise) {
    inAppHandles.remove(messageId)?.dismissed()
    null
  }

  override fun addListener(eventName: String) {
    // Required for NativeEventEmitter; events are pushed via RCTDeviceEventEmitter.
  }

  override fun removeListeners(count: Double) {
    // Required for NativeEventEmitter.
  }

  override fun onRequestPermissionsResult(
    requestCode: Int,
    permissions: Array<String>,
    grantResults: IntArray,
  ): Boolean {
    if (requestCode != PERMISSION_REQUEST_CODE) return false
    val granted = grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED &&
      NotificationManagerCompat.from(reactContext).areNotificationsEnabled()
    val waiting = synchronized(permissionLock) {
      promptShown = false
      permissionPromises.toList().also { permissionPromises.clear() }
    }
    // Permission-only JS result: SubscribeBanner / runSubscribeFlow call register once after this resolves.
    waiting.forEach { it.resolve(granted) }
    // Native SDK reports grant/deny on an existing Subscription without registering a new one.
    runCatching { ComRaid.reportNotificationPermission() }
    return true
  }

  private fun prefs() =
    reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

  private fun hasRequestedPermission(): Boolean =
    prefs().getBoolean(KEY_PERMISSION_REQUESTED, false)

  private fun markPermissionRequested() {
    prefs().edit().putBoolean(KEY_PERMISSION_REQUESTED, true).apply()
  }

  override fun presentLocalNotification(
    id: String,
    title: String,
    body: String,
    dataJson: String,
    pinned: Boolean,
    pinnedDurationMs: Double,
    actionsJson: String,
    sound: String,
    androidChannelId: String,
    promise: Promise,
  ) = resolve(promise) {
    ComRaid.presentLocalNotification(
      notification(
        id,
        title,
        body,
        dataJson,
        pinned,
        pinnedDurationMs,
        actionsJson,
        sound,
        androidChannelId,
      ),
    )
    null
  }

  override fun schedule(
    id: String,
    title: String,
    body: String,
    triggerAtMillis: Double,
    precision: String,
    fallbackPolicy: String,
    dataJson: String,
    pinned: Boolean,
    pinnedDurationMs: Double,
    actionsJson: String,
    sound: String,
    androidChannelId: String,
    promise: Promise,
  ) = resolve(promise) {
    scheduleResult(
      ComRaid.schedule(
        ComRaidScheduleRequest(
          notification = notification(
            id,
            title,
            body,
            dataJson,
            pinned,
            pinnedDurationMs,
            actionsJson,
            sound,
            androidChannelId,
          ),
          triggerAtMillis = triggerAtMillis.toLong(),
          precision = precision(precision),
          fallbackPolicy = fallback(fallbackPolicy),
        )
      )
    )
  }

  override fun startTimer(
    id: String,
    title: String,
    body: String,
    durationMillis: Double,
    precision: String,
    fallbackPolicy: String,
    dataJson: String,
    showCountdown: Boolean,
    countdownStyle: String,
    pinned: Boolean,
    pinnedDurationMs: Double,
    promise: Promise,
  ) = resolve(promise) {
    scheduleResult(
      ComRaid.startTimer(
        notification = notification(id, title, body, dataJson, pinned, pinnedDurationMs),
        durationMillis = durationMillis.toLong(),
        precision = precision(precision),
        fallbackPolicy = fallback(fallbackPolicy),
        showCountdown = showCountdown,
        countdownStyle = if (countdownStyle == "rightSide") CountdownStyle.RIGHT_SIDE else CountdownStyle.TOP,
      )
    )
  }

  override fun pauseTimer(id: String, promise: Promise) = resolve(promise) {
    timerResult(ComRaid.pauseTimer(id))
  }

  override fun resumeTimer(id: String, promise: Promise) = resolve(promise) {
    timerResult(ComRaid.resumeTimer(id))
  }

  override fun cancelTimer(id: String, promise: Promise) = resolve(promise) {
    ComRaid.cancelTimer(id)
    null
  }

  override fun timers(promise: Promise) = resolve(promise) {
    Arguments.createArray().apply {
      ComRaid.timers().forEach { timer ->
        pushMap(timerResult(timer))
      }
    }
  }

  override fun cancel(id: String, promise: Promise) = resolve(promise) {
    ComRaid.cancel(id)
    null
  }

  override fun removeNotification(id: String, promise: Promise) = resolve(promise) {
    ComRaid.removeNotification(id)
    null
  }

  override fun pendingSchedules(promise: Promise) = resolve(promise) {
    Arguments.createArray().apply {
      ComRaid.pendingSchedules().forEach { request ->
        pushMap(Arguments.createMap().apply {
          putString("id", request.notification.id)
          putString("title", request.notification.title)
          putString("body", request.notification.body)
          putDouble("triggerAtMillis", request.triggerAtMillis.toDouble())
        })
      }
    }
  }

  private fun attachNativeListeners() = synchronized(listenerLock) {
    if (listenersAttached) return
    listenersAttached = true
    // This listener only forwards events. It counts as a handler once JavaScript has one.
    ComRaid.addForegroundMessageListener(foregroundListener, foregroundHandlerRegistered)
    ComRaid.addBackgroundMessageListener(backgroundListener)
    ComRaid.addNotificationOpenedListener(openedListener)
    ComRaid.addTokenRefreshListener(tokenListener)
    ComRaid.addInAppMessageListener(inAppListener)
  }

  private fun detachNativeListeners() = synchronized(listenerLock) {
    if (!listenersAttached) return
    listenersAttached = false
    ComRaid.removeForegroundMessageListener(foregroundListener)
    ComRaid.removeBackgroundMessageListener(backgroundListener)
    ComRaid.removeNotificationOpenedListener(openedListener)
    ComRaid.removeTokenRefreshListener(tokenListener)
    ComRaid.removeInAppMessageListener(inAppListener)
    // A presenter outliving its JS side would hand every message to nobody and draw none.
    ComRaid.setInAppMessagePresenter(null)
    inAppHandles.clear()
  }

  private fun emitInApp(type: String, message: InAppMessage, button: InAppButton?) {
    emit(
      EVENT_IN_APP_LIFECYCLE,
      Arguments.createMap().apply {
        putString("type", type)
        putMap("message", inAppMessageMap(message))
        if (button != null) putMap("button", inAppButtonMap(button))
      },
    )
  }

  /** The wire shape the JS layer parses. Window instants are epoch milliseconds. */
  private fun inAppMessageMap(message: InAppMessage): WritableMap = Arguments.createMap().apply {
    putString("id", message.id)
    putString("layout", message.layout.wire)
    putString("title", message.title)
    putString("body", message.body)
    message.imageUrl?.let { putString("imageUrl", it) }
    putArray(
      "buttons",
      Arguments.createArray().apply { message.buttons.forEach { pushMap(inAppButtonMap(it)) } },
    )
    message.startAtMillis?.let { putDouble("startAt", it.toDouble()) }
    message.endAtMillis?.let { putDouble("endAt", it.toDouble()) }
    putBoolean("isTest", message.isTest)
  }

  private fun inAppButtonMap(button: InAppButton): WritableMap = Arguments.createMap().apply {
    putString("id", button.id)
    putString("label", button.label)
    button.deepLink?.let { putString("deepLink", it) }
  }

  private fun stringMap(values: Map<String, String>): WritableMap = Arguments.createMap().apply {
    values.forEach { (key, value) -> putString(key, value) }
  }

  private fun emit(eventName: String, payload: WritableMap) {
    if (!reactContext.hasActiveReactInstance()) return
    reactContext
      .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit(eventName, payload)
  }

  private fun remoteMessageMap(event: RemoteMessageEvent): WritableMap =
    Arguments.createMap().apply {
      event.messageId?.let { putString("messageId", it) }
      event.deliveryId?.let { putString("deliveryId", it) }
      event.attributionToken?.let { putString("attributionToken", it) }
      event.title?.let { putString("title", it) }
      event.body?.let { putString("body", it) }
      event.deepLink?.let { putString("deepLink", it) }
      event.actionId?.let { putString("actionId", it) }
      event.imageUrl?.let { putString("imageUrl", it) }
      event.subtitle?.let { putString("subtitle", it) }
      event.sound?.let { putString("sound", it) }
      event.badge?.let { putInt("badge", it) }
      event.threadId?.let { putString("threadId", it) }
      event.androidChannelId?.let { putString("androidChannelId", it) }
      putString("priority", event.priority)
      event.countdownEndsAt?.let { putDouble("countdownEndsAt", it.toDouble()) }
      event.pinnedUntil?.let { putDouble("pinnedUntil", it.toDouble()) }
      putMap(
        "data",
        Arguments.createMap().apply {
          event.data.forEach { (k, v) -> putString(k, v) }
        },
      )
      if (event.actions.isNotEmpty()) {
        putArray(
          "actions",
          Arguments.createArray().apply {
            event.actions.forEach { action ->
              pushMap(
                Arguments.createMap().apply {
                  putString("id", action.id)
                  putString("text", action.text)
                  action.icon?.let { putString("icon", it) }
                },
              )
            }
          },
        )
      }
    }

  private fun parseRemoteMessage(messageJson: String): RemoteMessageEvent {
    val json = JSONObject(messageJson)
    val dataJson = json.optJSONObject("data")
    val data = buildMap<String, String> {
      dataJson?.keys()?.forEach { key -> put(key, dataJson.optString(key)) }
    }
    val actionsJson = json.optJSONArray("actions")
    val actions = buildList {
      if (actionsJson != null) {
        for (i in 0 until actionsJson.length()) {
          val obj = actionsJson.optJSONObject(i) ?: continue
          val id = obj.optString("id").trim()
          val text = obj.optString("text").trim()
          if (id.isEmpty() || text.isEmpty()) continue
          add(
            RemoteMessageAction(
              id = id,
              text = text,
              icon = obj.optString("icon").trim().takeIf { it.isNotEmpty() },
            ),
          )
        }
      }
    }
    return RemoteMessageEvent(
      messageId = json.optString("messageId").takeIf { it.isNotBlank() },
      deliveryId = json.optString("deliveryId").takeIf { it.isNotBlank() },
      attributionToken = json.optString("attributionToken").takeIf { it.isNotBlank() },
      title = json.optString("title").takeIf { it.isNotBlank() },
      body = json.optString("body").takeIf { it.isNotBlank() },
      data = data,
      deepLink = json.optString("deepLink").takeIf { it.isNotBlank() },
      actions = actions,
      actionId = json.optString("actionId").takeIf { it.isNotBlank() },
      imageUrl = json.optString("imageUrl").takeIf { it.isNotBlank() },
      subtitle = json.optString("subtitle").takeIf { it.isNotBlank() },
      sound = json.optString("sound").takeIf { it.isNotBlank() },
      badge = if (json.has("badge")) json.optInt("badge", -1).takeIf { it >= 0 } else null,
      threadId = json.optString("threadId").takeIf { it.isNotBlank() },
      androidChannelId = json.optString("androidChannelId").takeIf { it.isNotBlank() },
      priority = json.optString("priority").takeIf { it == "high" || it == "normal" } ?: "high",
      countdownEndsAt = json.optLong("countdownEndsAt").takeIf { it > 0 },
      pinnedUntil = json.optLong("pinnedUntil").takeIf { it > 0 },
    )
  }

  private fun notification(
    id: String,
    title: String,
    body: String,
    dataJson: String,
    pinned: Boolean,
    pinnedDurationMs: Double,
    actionsJson: String = "[]",
    sound: String = "",
    androidChannelId: String = "",
  ): ComRaidNotification {
    val json = JSONObject(dataJson)
    val data = buildMap {
      json.keys().forEach { key -> put(key, json.getString(key)) }
    }
    val actions = actions(actionsJson)
    val channelId = androidChannelId.takeIf { it.isNotBlank() }
    return ComRaidNotification(
      id = id,
      title = title,
      body = body,
      channelId = channelId,
      data = data,
      pinned = pinned,
      // JS sends 0 for "use the default".
      pinnedDurationMillis = pinnedDurationMs.toLong().takeIf { it > 0 }
        ?: ComRaidNotification.DEFAULT_PINNED_DURATION_MILLIS,
      actions = actions,
      sound = sound.takeIf { it.isNotBlank() },
    )
  }

  private fun actions(actionsJson: String): List<ComRaidNotificationAction> {
    if (actionsJson.isBlank()) return emptyList()
    val array = JSONArray(actionsJson)
    return buildList {
      for (i in 0 until array.length()) {
        val obj = array.optJSONObject(i) ?: continue
        add(
          ComRaidNotificationAction(
            id = obj.optString("id"),
            text = obj.optString("text"),
            icon = obj.optString("icon").trim().takeIf { it.isNotEmpty() },
          ),
        )
      }
    }
  }

  private fun jsonObjectToMap(json: JSONObject): Map<String, Any?> = buildMap {
    json.keys().forEach { key ->
      put(key, jsonValue(json.get(key)))
    }
  }

  private fun jsonValue(value: Any?): Any? = when (value) {
    JSONObject.NULL, null -> null
    is JSONObject -> jsonObjectToMap(value)
    is JSONArray -> (0 until value.length()).map { jsonValue(value.get(it)) }
    else -> value
  }

  private fun precision(value: String) = when (value) {
    "exact" -> SchedulePrecision.EXACT
    "inexact" -> SchedulePrecision.INEXACT
    else -> error("Unsupported precision '$value'")
  }

  private fun fallback(value: String) = when (value) {
    "fail" -> FallbackPolicy.FAIL
    "useInexact" -> FallbackPolicy.USE_INEXACT
    else -> error("Unsupported fallback policy '$value'")
  }

  private fun scheduleResult(value: com.comraid.android.models.ComRaidScheduleResult) = Arguments.createMap().apply {
    putString("id", value.id)
    putString("requestedPrecision", value.requestedPrecision.name.lowercase())
    putString("appliedPrecision", value.appliedPrecision.name.lowercase())
    putDouble("triggerAtMillis", value.triggerAtMillis.toDouble())
    putString("fallbackReason", value.fallbackReason ?: "")
  }

  private fun timerResult(value: com.comraid.android.models.ComRaidTimer) = Arguments.createMap().apply {
    putString("id", value.id)
    putString("title", value.notification.title)
    putString("body", value.notification.body)
    putString("state", value.state.name.lowercase())
    putDouble("triggerAtMillis", (value.targetAtMillis ?: 0L).toDouble())
    putDouble("remainingDurationMs", value.remainingDurationMillis.toDouble())
  }

  private inline fun resolve(promise: Promise, block: () -> Any?) {
    try {
      promise.resolve(block())
    } catch (error: Throwable) {
      promise.reject("COMRAID_ERROR", error.message, error)
    }
  }

  companion object {
    const val NAME = NativeComraidSpec.NAME
    private const val META_CHANNEL_ID = "com.comraid.DEFAULT_CHANNEL_ID"
    private const val META_CHANNEL_NAME = "com.comraid.DEFAULT_CHANNEL_NAME"
    private const val META_CHANNEL_IMPORTANCE = "com.comraid.DEFAULT_CHANNEL_IMPORTANCE"
    private const val META_CHANNEL_SOUND = "com.comraid.DEFAULT_CHANNEL_SOUND"
    private const val META_SMALL_ICON = "com.comraid.SMALL_ICON_RESOURCE"
    private const val META_NOTIFICATION_COLOR = "com.comraid.DEFAULT_NOTIFICATION_COLOR"
    private const val PERMISSION_REQUEST_CODE = 43_117

    /** How long a permission request waits for a screen before it fails with NO_ACTIVITY. */
    private const val ACTIVITY_WAIT_MS = 10_000L
    private const val PREFS_NAME = "com.comraid.reactnative"
    private const val KEY_PERMISSION_REQUESTED = "notification_permission_requested"
    private const val EVENT_MESSAGE = "comraid_message"
    private const val EVENT_BACKGROUND_MESSAGE = "comraid_background_message"
    private const val EVENT_NOTIFICATION_OPENED = "comraid_notification_opened"
    private const val EVENT_TOKEN_REFRESH = "comraid_token_refresh"
    private const val EVENT_IN_APP_PRESENT = "comraid_in_app_present"
    private const val EVENT_IN_APP_LIFECYCLE = "comraid_in_app_lifecycle"
  }
}
