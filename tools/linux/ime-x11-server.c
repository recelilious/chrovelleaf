#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <X11/Xlib.h>
#include <xcb/xcb.h>
#include <xcb-imdkit/encoding.h>
#include <xcb-imdkit/imdkit.h>

static void handle_request(xcb_im_t *server, xcb_im_client_t *client, xcb_im_input_context_t *context,
                           const xcb_im_packet_header_fr_t *header, void *message, void *data,
                           void *userdata) {
    (void)client;
    (void)message;
    if (header->major_opcode == XCB_XIM_SET_IC_VALUES) {
        const xcb_im_preedit_attr_t *attrs = xcb_im_input_context_get_preedit_attr(context);
        fprintf(stderr, "spot=%d,%d style=0x%x\n", attrs->spot_location.x,
                attrs->spot_location.y, xcb_im_input_context_get_input_style(context));
    }
    if (header->major_opcode != XCB_XIM_FORWARD_EVENT) {
        return;
    }
    xcb_key_press_event_t *key = data;
    xcb_connection_t *connection = userdata;
    xcb_get_keyboard_mapping_cookie_t request = xcb_get_keyboard_mapping(connection, key->detail, 1);
    xcb_get_keyboard_mapping_reply_t *mapping = xcb_get_keyboard_mapping_reply(connection, request, NULL);
    if (!mapping || !mapping->keysyms_per_keycode) {
        free(mapping);
        return;
    }
    xcb_keysym_t symbol = xcb_get_keyboard_mapping_keysyms(mapping)[0];
    free(mapping);
    bool composing = xcb_im_input_context_get_data(context) != NULL;
    static char marked[] = "ni";
    if (symbol == 'n' && !composing) {
        xcb_im_input_context_set_data(context, marked, NULL);
        xcb_im_preedit_start_callback(server, context);
        uint32_t feedback[] = {2, 2};
        xcb_im_preedit_draw_fr_t draw = {
            .caret = 2, .length_of_preedit_string = 2, .preedit_string = (uint8_t *)marked,
            .feedback_array = {2, feedback},
        };
        xcb_im_preedit_draw_callback(server, context, &draw);
        fprintf(stderr, "sent preedit ni\n");
    } else if (composing && (symbol == 0xff0d || symbol == 0xff1b)) {
        xcb_im_input_context_set_data(context, NULL, NULL);
        if (symbol == 0xff0d) {
            const char commit[] = "你好";
            size_t length = 0;
            char *encoded = xcb_utf8_to_compound_text(commit, strlen(commit), &length);
            if (encoded) {
                xcb_im_commit_string(server, context, XCB_XIM_LOOKUP_CHARS, encoded, length, 0);
                free(encoded);
            }
            fprintf(stderr, "sent commit and end-preedit\n");
        } else {
            fprintf(stderr, "sent cancel/end-preedit\n");
        }
        xcb_im_preedit_done_callback(server, context);
    } else {
        xcb_im_forward_event(server, context, key);
    }
}

int main(void) {
    int screen_number;
    xcb_connection_t *connection = xcb_connect(NULL, &screen_number);
    if (xcb_connection_has_error(connection)) {
        return 1;
    }
    xcb_screen_iterator_t screens = xcb_setup_roots_iterator(xcb_get_setup(connection));
    for (int index = 0; index < screen_number; index++) {
        xcb_screen_next(&screens);
    }
    const xcb_screen_t *screen = screens.data;
    xcb_window_t window = xcb_generate_id(connection);
    xcb_create_window(connection, 0, window, screen->root, 0, 0, 1, 1, 0, XCB_WINDOW_CLASS_INPUT_ONLY, 0, 0, NULL);
    uint32_t style_values[] = {XIMPreeditCallbacks | XIMStatusNothing};
    xcb_im_styles_t styles = {1, style_values};
    char *encoding_names[] = {"COMPOUND_TEXT"};
    xcb_im_encodings_t encodings = {1, encoding_names};
    xcb_compound_text_init();
    xcb_im_t *server = xcb_im_create(connection, screen_number, window, "chrovelleaf-probe",
                                    XCB_IM_ALL_LOCALES, &styles, NULL, NULL, &encodings, 0,
                                    handle_request, connection);
    if (!server || !xcb_im_open_im(server)) {
        return 2;
    }
    fputs("XIM probe opened\n", stderr);
    for (xcb_generic_event_t *event = xcb_wait_for_event(connection); event; event = xcb_wait_for_event(connection)) {
        xcb_im_filter_event(server, event);
        free(event);
    }
    xcb_im_close_im(server);
    xcb_im_destroy(server);
    xcb_disconnect(connection);
    return 0;
}
