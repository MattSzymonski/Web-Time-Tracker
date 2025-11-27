// Content script to track user activity and media playback

let activityTimeout = null;
let mediaCheckInterval = null;
let lastMediaState = false;

/**
 * Notifies background script of user activity
 * Throttled to 500ms to avoid excessive messaging
 */
function notifyUserActivity() {
  if (activityTimeout) return;
  
  activityTimeout = setTimeout(() => {
    activityTimeout = null;
  }, 500);
  
  chrome.runtime.sendMessage({ 
    type: 'userActivity',
    isVisible: !document.hidden 
  }).catch(() => {});
}

/**
 * Checks if any video or audio element is currently playing
 * Sends message to background script only when playback state changes
 */
function checkMediaPlayback() {
  const videos = document.querySelectorAll('video');
  const audios = document.querySelectorAll('audio');
  
  let isPlaying = false;
  
  for (const video of videos) {
    if (!video.paused && !video.ended && video.readyState > 2) {
      isPlaying = true;
      break;
    }
  }
  
  if (!isPlaying) {
    for (const audio of audios) {
      if (!audio.paused && !audio.ended && audio.readyState > 2) {
        isPlaying = true;
        break;
      }
    }
  }
  
  const isVisible = !document.hidden;
  const shouldTrack = isPlaying && isVisible;
  
  if (shouldTrack !== lastMediaState) {
    lastMediaState = shouldTrack;
    chrome.runtime.sendMessage({ 
      type: 'mediaActivity',
      isPlaying: shouldTrack,
      isVisible: isVisible
    }).catch(() => {});
  }
}

// Listen for user interactions
window.addEventListener('scroll', notifyUserActivity, { passive: true });
window.addEventListener('wheel', notifyUserActivity, { passive: true });
window.addEventListener('touchmove', notifyUserActivity, { passive: true });
window.addEventListener('click', notifyUserActivity, { passive: true });
window.addEventListener('keydown', notifyUserActivity, { passive: true });
window.addEventListener('mousemove', notifyUserActivity, { passive: true });

// Listen for visibility changes
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    notifyUserActivity();
  }
  checkMediaPlayback();
});

// Check media playback every 2 seconds
mediaCheckInterval = setInterval(checkMediaPlayback, 2000);

// Initial check
checkMediaPlayback();
