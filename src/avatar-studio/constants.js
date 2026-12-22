// 模块六：头像工坊（双击头像裁剪、公共图库与跨端主题锁自动解绑）- 常量定义
export const AVATAR_STUDIO_LOG_PREFIX = '[ST-betterCSS][AvatarStudio]';
export const AVATAR_STUDIO_UNIFIED_KEY = 'avatarStudio';
export const AVATAR_STUDIO_LEGACY_GLOBAL_KEY = '__ST_AVATAR_CROPPER_RUNNER_INSTANCE__';

export const AVATAR_DB_FILENAME = 'tt_avatar_studio_db.json';
export const AVATAR_DB_FILE_URL = `/user/files/${AVATAR_DB_FILENAME}`;

export const AVATAR_LEGACY_LS_KEYS = [
    'TT_AVATAR_STUDIO_CHAT_ONLY_V11',
    'TT_AVATAR_STUDIO_CHAT_ONLY_V10',
    'TT_AVATAR_STUDIO_FILE_CACHE_V9',
    'TT_AVATAR_STUDIO_FILE_CACHE_V8',
    'TT_AVATAR_STUDIO_BACKUP_V7',
];

export const AVATAR_LEGACY_EXT_KEYS = [
    'ttAvatarStudio',
    'avatarThemeBindings',
    'avatarThemeCrops',
    'userGalleryImages',
    'charSharedGalleryImages',
    'charGalleryImages',
    'avatarGalleryBtnVisible',
];

export const AVATAR_BINDINGS_STYLE_ID = 'st-avatar-bindings-style';
export const AVATAR_STUDIO_STYLE_ID = 'tt-avatar-studio-styles';
export const AVATAR_POPOVER_ID = 'tt-avatar-action-popover';
export const AVATAR_MODAL_ROOT_ID = 'tt-studio-modal-root';

export const SAFE_FALLBACK_SVG =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">' +
            '<rect width="240" height="240" rx="24" fill="#2a2d35"/>' +
            '<circle cx="120" cy="92" r="42" fill="#64748b"/>' +
            '<path d="M52 196 C52 150, 188 150, 188 196" fill="#64748b"/>' +
            '</svg>'
    );

export function createEmptyAvatarStore() {
    return {
        userSharedGallery: [],
        charSharedGallery: [],
        chatBindings: {},
        chatCrops: {},
        chatCropBoxes: {},
        enableDoubleClickAvatar: true,
        disableSingleClickZoom: true,
        autoUnlockThemeBind: true,
    };
}
