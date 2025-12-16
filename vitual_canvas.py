import cv2
import mediapipe as mp
import numpy as np
import math

class Smoother:
    """Menghaluskan gerakan tangan agar tidak bergetar"""
    def __init__(self, alpha=0.5):
        self.alpha = alpha
        self.value = None

    def update(self, new_value):
        if self.value is None:
            self.value = np.array(new_value, dtype=np.float32)
        else:
            self.value = (np.array(new_value, dtype=np.float32) * self.alpha) + \
                         (self.value * (1.0 - self.alpha))
        return self.value.astype(int)

class UltimateHologram:
    def __init__(self):
        self.mp_hands = mp.solutions.hands
        self.hands = self.mp_hands.Hands(
            static_image_mode=False,
            max_num_hands=2,
            min_detection_confidence=0.8,
            min_tracking_confidence=0.7
        )
        self.mp_draw = mp.solutions.drawing_utils
        
        # Objek dan State
        self.objects = []
        self.current_shape_type = 'cube'
        self.trash_area = {'x': 1100, 'y': 600, 'w': 150, 'h': 100}
        
        # Smoother terpisah untuk Kanan (R) dan Kiri (L)
        self.smoothers = {'Right': Smoother(0.3), 'Left': Smoother(0.3)}
        
        # State Interaksi
        self.state = {
            'held_obj_idx': -1,      # Index object yg dipegang Kanan
            'edit_obj_idx': -1,      # Index object yg diedit Kiri
            'vertex_idx': -1,        # Index vertex yg ditarik Kiri
            'mode_left': 'idle',     # 'idle', 'vertex', 'resize'
            'prev_r_pos': None       # Posisi tangan kanan frame sebelumnya (untuk rotasi)
        }
        
        self.frame_count = 0

        # Template Geometri
        self.templates = {
            'cube': {
                'verts': [[-1,-1,-1], [1,-1,-1], [1,1,-1], [-1,1,-1], [-1,-1,1], [1,-1,1], [1,1,1], [-1,1,1]],
                'faces': [[0,1,2,3], [4,5,6,7], [0,4,7,3], [1,5,6,2], [0,1,5,4], [3,2,6,7]]
            },
            'pyramid': {
                'verts': [[-1,-1,-1], [1,-1,-1], [1,1,-1], [-1,1,-1], [0,0,1]],
                'faces': [[0,1,2,3], [0,1,4], [1,2,4], [2,3,4], [3,0,4]]
            }
        }

    def create_object(self, shape_type, pos):
        template = self.templates[shape_type]
        self.objects.append({
            'type': shape_type,
            'pos': np.array(pos, dtype=np.float32),
            'base_scale': 70.0,
            'scale': 70.0,
            'verts': np.array(template['verts'], dtype=np.float32), 
            'faces': template['faces'],
            'rot': [0.5, 0.5], # Rotasi awal
            'is_held': False
        })

    def get_hands_data(self, img):
        """Memisahkan data tangan Kiri vs Kanan"""
        img_rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
        results = self.hands.process(img_rgb)
        hands_dict = {'Right': None, 'Left': None}
        
        if results.multi_hand_landmarks and results.multi_handedness:
            for idx, hand_lms in enumerate(results.multi_hand_landmarks):
                # Cek Label (Left/Right)
                # Note: MediaPipe mirror -> 'Left' is user's left hand
                label = results.multi_handedness[idx].classification[0].label
                
                h, w, c = img.shape
                # Smooth Position (Index Finger)
                raw_cx = int(hand_lms.landmark[8].x * w)
                raw_cy = int(hand_lms.landmark[8].y * h)
                smooth_pos = self.smoothers[label].update([raw_cx, raw_cy])
                
                # Cek Pinch (Jempol & Telunjuk)
                tx, ty = int(hand_lms.landmark[4].x * w), int(hand_lms.landmark[4].y * h)
                dist = math.hypot(tx - smooth_pos[0], ty - smooth_pos[1])
                is_pinching = dist < 45

                hands_dict[label] = {
                    'pos': smooth_pos,
                    'pinching': is_pinching,
                    'raw_lms': hand_lms # Untuk debug visual
                }
                
                # Visualisasi Label Tangan
                color = (255, 0, 0) if label == 'Right' else (0, 0, 255) # Kanan: Biru, Kiri: Merah
                cv2.putText(img, label[0], (smooth_pos[0]-10, smooth_pos[1]-20), 1, 2, color, 2)
                
                # Visualisasi Cursor
                cursor_col = (0, 255, 0) if is_pinching else color
                cv2.circle(img, (smooth_pos[0], smooth_pos[1]), 8, cursor_col, -1)

        return hands_dict

    def project(self, obj, render_pos):
        """Matematika 3D ke 2D"""
        points_2d = []
        ax, ay = obj['rot']
        rx = np.array([[1, 0, 0], [0, np.cos(ax), -np.sin(ax)], [0, np.sin(ax), np.cos(ax)]])
        ry = np.array([[np.cos(ay), 0, np.sin(ay)], [0, 1, 0], [-np.sin(ay), 0, np.cos(ay)]])
        
        for v in obj['verts']:
            rotated = np.dot(v, rx)
            rotated = np.dot(rotated, ry)
            px = int(rotated[0] * obj['scale'] + render_pos[0])
            py = int(rotated[1] * obj['scale'] + render_pos[1])
            points_2d.append([px, py])
        return np.array(points_2d)

    def draw_scene(self, img, hands):
        # 1. Update State Logika (Kanan & Kiri)
        self.update_interaction(hands)

        # 2. Render UI
        self.draw_ui(img)

        # 3. Render Objects
        for i, obj in enumerate(self.objects):
            # Animasi Idle (Jika tidak dipegang siapa-siapa)
            render_pos = obj['pos'].copy()
            if not obj['is_held'] and self.state['edit_obj_idx'] != i:
                # Floating effect
                render_pos[1] += math.sin(self.frame_count * 0.04) * 10
                obj['scale'] = obj['base_scale'] + math.sin(self.frame_count * 0.02) * 2
                obj['rot'][1] += 0.005 # Auto rotate slow
            
            points_2d = self.project(obj, render_pos)
            
            # --- Rendering Hologram Neon Ungu ---
            overlay = img.copy()
            neon_color = (255, 0, 255) # Magenta
            
            # Draw Faces
            for face in obj['faces']:
                pts = points_2d[face]
                cv2.fillPoly(overlay, [pts], (60, 0, 60)) # Ungu Gelap Transparan
                cv2.polylines(overlay, [pts], True, neon_color, 2) # Garis Neon

            cv2.addWeighted(overlay, 0.6, img, 0.4, 0, img)
            
            # Highlight Vertex jika Tangan Kiri dekat (Mode Edit)
            left_hand = hands['Left']
            if left_hand:
                for idx_v, p in enumerate(points_2d):
                    # Cek jarak tangan kiri ke vertex
                    dist = math.hypot(left_hand['pos'][0] - p[0], left_hand['pos'][1] - p[1])
                    if dist < 25:
                        cv2.circle(img, p, 8, (0, 255, 255), -1) # Kuning jika dekat
                    else:
                        cv2.circle(img, p, 3, (255, 200, 255), -1) # Putih biasa

    def update_interaction(self, hands):
        r_hand = hands['Right']
        l_hand = hands['Left']

        # --- LOGIKA TANGAN KANAN (MOVE & ROTATE) ---
        if r_hand and r_hand['pinching']:
            cx, cy = r_hand['pos']
            
            # Jika belum memegang apapun, cari objek terdekat
            if self.state['held_obj_idx'] == -1:
                # Cek UI Click
                if cy < 80:
                    if 20 < cx < 120: self.current_shape_type = 'cube'
                    elif 140 < cx < 260: self.current_shape_type = 'pyramid'
                    elif 280 < cx < 340: 
                        self.create_object(self.current_shape_type, (640, 360))
                        cv2.waitKey(200)
                else:
                    # Cek Tabrakan dengan Objek
                    for i, obj in enumerate(reversed(self.objects)):
                        idx = len(self.objects) - 1 - i
                        if math.hypot(cx - obj['pos'][0], cy - obj['pos'][1]) < obj['scale']:
                            self.state['held_obj_idx'] = idx
                            obj['is_held'] = True
                            self.state['prev_r_pos'] = np.array([cx, cy])
                            break
            
            # Jika sedang memegang -> Move & Rotate Logic
            else:
                idx = self.state['held_obj_idx']
                obj = self.objects[idx]
                
                # 1. MOVE (Posisi mengikuti tangan)
                obj['pos'][0] = cx
                obj['pos'][1] = cy
                
                # 2. ROTATE (Berdasarkan delta gerakan tangan / momentum)
                if self.state['prev_r_pos'] is not None:
                    delta = np.array([cx, cy]) - self.state['prev_r_pos']
                    # Gerak Horizontal -> Rotasi Sumbu Y
                    obj['rot'][1] += delta[0] * 0.015
                    # Gerak Vertikal -> Rotasi Sumbu X
                    obj['rot'][0] -= delta[1] * 0.015
                
                self.state['prev_r_pos'] = np.array([cx, cy])
        
        else:
            # Jika dilepas
            if self.state['held_obj_idx'] != -1:
                # Cek Trash
                obj = self.objects[self.state['held_obj_idx']]
                ox, oy = obj['pos']
                tx, ty, tw, th = self.trash_area['x'], self.trash_area['y'], self.trash_area['w'], self.trash_area['h']
                if tx < ox < tx+tw and ty < oy < ty+th:
                    self.objects.pop(self.state['held_obj_idx'])
                else:
                    obj['is_held'] = False
                
                self.state['held_obj_idx'] = -1
                self.state['prev_r_pos'] = None

        # --- LOGIKA TANGAN KIRI (EDIT VERTEX & RESIZE) ---
        if l_hand and l_hand['pinching']:
            cx, cy = l_hand['pos']
            
            # Jika belum dalam mode edit
            if self.state['mode_left'] == 'idle':
                # Priority 1: Cek Vertex (Siku)
                found_vertex = False
                for i, obj in enumerate(reversed(self.objects)):
                    idx = len(self.objects) - 1 - i
                    points_2d = self.project(obj, obj['pos'])
                    for v_id, p in enumerate(points_2d):
                        if math.hypot(cx - p[0], cy - p[1]) < 30:
                            self.state['edit_obj_idx'] = idx
                            self.state['vertex_idx'] = v_id
                            self.state['mode_left'] = 'vertex'
                            found_vertex = True
                            break
                    if found_vertex: break
                
                # Priority 2: Cek Body (Resize)
                if not found_vertex:
                    for i, obj in enumerate(reversed(self.objects)):
                        idx = len(self.objects) - 1 - i
                        dist_to_center = math.hypot(cx - obj['pos'][0], cy - obj['pos'][1])
                        # Resize aktif jika tangan dekat dengan objek tapi bukan di pusatnya
                        if dist_to_center < obj['scale'] * 1.5:
                            self.state['edit_obj_idx'] = idx
                            self.state['mode_left'] = 'resize'
                            break
            
            # EKSEKUSI TANGAN KIRI
            idx = self.state['edit_obj_idx']
            if idx != -1 and idx < len(self.objects):
                obj = self.objects[idx]
                
                if self.state['mode_left'] == 'vertex':
                    # Tarik Siku (Vertex Editing)
                    # Kalkulasi posisi relatif vertex
                    rel_x = (cx - obj['pos'][0]) / obj['scale']
                    rel_y = (cy - obj['pos'][1]) / obj['scale']
                    
                    # Update koordinat vertex asli (tanpa peduli rotasi utk simplifikasi kontrol)
                    # Kita batalkan efek rotasi sementara untuk editing intuitif 2D
                    inv_rot_x = rel_x # Simplifikasi
                    inv_rot_y = rel_y 
                    
                    obj['verts'][self.state['vertex_idx']][0] = inv_rot_x
                    obj['verts'][self.state['vertex_idx']][1] = inv_rot_y

                elif self.state['mode_left'] == 'resize':
                    # Resize based on distance from object center
                    dist_to_center = math.hypot(cx - obj['pos'][0], cy - obj['pos'][1])
                    # Minimal size 20, Max 200
                    new_scale = max(20, min(dist_to_center, 250))
                    obj['base_scale'] = new_scale
                    obj['scale'] = new_scale

        else:
            # Reset Left Hand State
            self.state['mode_left'] = 'idle'
            self.state['edit_obj_idx'] = -1
            self.state['vertex_idx'] = -1

    def draw_ui(self, img):
        # Info Box
        cv2.putText(img, "RIGHT HAND: Move & Rotate", (20, 400), 1, 1, (255, 200, 100), 1)
        cv2.putText(img, "LEFT HAND: Resize & Edit Shape", (20, 430), 1, 1, (100, 200, 255), 1)
        
        # Menu Buttons
        cv2.rectangle(img, (20, 20), (120, 70), (50,0,50), -1)
        cv2.putText(img, "CUBE", (30, 55), 1, 2, (255,0,255), 2)
        cv2.rectangle(img, (140, 20), (260, 70), (50,0,50), -1)
        cv2.putText(img, "PYRA", (150, 55), 1, 2, (255,0,255), 2)
        cv2.rectangle(img, (280, 20), (340, 70), (0, 255, 0), 2)
        cv2.putText(img, "+", (295, 55), 1, 3, (0,255,0), 3)

        # Trash
        tx, ty, tw, th = self.trash_area['x'], self.trash_area['y'], self.trash_area['w'], self.trash_area['h']
        cv2.rectangle(img, (tx, ty), (tx+tw, ty+th), (0, 0, 100), -1)
        cv2.rectangle(img, (tx, ty), (tx+tw, ty+th), (0, 0, 255), 2)
        cv2.putText(img, "DELETE", (tx+20, ty+60), 1, 1.5, (0, 0, 255), 2)

    def run(self):
        cap = cv2.VideoCapture(0)
        cap.set(3, 1280)
        cap.set(4, 720)
        print("Ultimate Hologram Active.")
        
        while True:
            success, img = cap.read()
            if not success: break
            img = cv2.flip(img, 1)
            self.frame_count += 1
            
            # Dark Theme Background
            img = cv2.convertScaleAbs(img, alpha=0.7, beta=-30)

            # Get Hands Data (Separated L/R)
            hands = self.get_hands_data(img)
            
            # Main Rendering Pipeline
            self.draw_scene(img, hands)
            
            cv2.imshow("Tony Stark UI", img)
            if cv2.waitKey(1) & 0xFF == ord('q'): break
        
        cap.release()
        cv2.destroyAllWindows()

if __name__ == "__main__":
    app = UltimateHologram()
    app.run()