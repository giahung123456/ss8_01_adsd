import {useEffect, useState} from 'react';

const empty = {roomId: '1', owner: 'Nam', title: '', date: '2026-12-16', startTime: '09:00', endTime: '10:00'};

export default function BookingForm({initialRoomId}) {
  const [rooms, setRooms] = useState([]);
  const [form, setForm] = useState({...empty, roomId: initialRoomId ? String(initialRoomId) : empty.roomId});
  const [feedback, setFeedback] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/rooms')
      .then((response) => {
        if (!response.ok) throw new Error('Không tải được danh sách phòng');
        return response.json();
      })
      .then((data) => {
        if (active) setRooms(data);
      })
      .catch((err) => {
        if (active) {
          setFeedback({type: 'error', text: err.message || 'Không tải được danh sách phòng'});
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const field = (name) => ({
    value: form[name],
    onChange: (event) => {
      const value = event.target.value;
      setForm((prev) => ({...prev, [name]: value}));
      setFeedback((prev) => (prev?.type === 'success' ? null : prev));
    },
  });

  const submit = async (event) => {
    event.preventDefault();
    if (!form.title.trim()) {
      setFeedback({type: 'error', text: 'Vui lòng nhập nội dung cuộc họp.'});
      return;
    }
    if (!form.date || !form.startTime || !form.endTime) {
      setFeedback({type: 'error', text: 'Vui lòng chọn đầy đủ ngày và khung giờ đặt phòng.'});
      return;
    }
    if (form.endTime <= form.startTime) {
      setFeedback({type: 'error', text: 'Giờ kết thúc phải sau giờ bắt đầu.'});
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const response = await fetch('/api/bookings', {
        method: 'POST',
        headers: {'content-type': 'application/json'},
        body: JSON.stringify(form),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setFeedback({type: 'error', text: result.error || 'Không thể đặt phòng'});
        return;
      }
      setFeedback({type: 'success', text: 'Đã đặt phòng'});
      setForm((prev) => ({...prev, title: ''}));
    } catch {
      setFeedback({type: 'error', text: 'Không thể kết nối máy chủ. Vui lòng thử lại.'});
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="booking-form" onSubmit={submit} noValidate>
      <label>
        Phòng
        <select {...field('roomId')}>
          {rooms.map((room) => (
            <option key={room.id} value={room.id}>
              {room.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Nội dung
        <input type="text" placeholder="Ví dụ: Họp nhóm tuần" {...field('title')} />
      </label>
      <label>
        Ngày
        <input type="date" {...field('date')} />
      </label>
      <div className="booking-time-row">
        <label>
          Từ
          <input type="time" {...field('startTime')} />
        </label>
        <label>
          Đến
          <input type="time" {...field('endTime')} />
        </label>
      </div>
      <button type="submit" className="btn-primary booking-submit-btn" disabled={submitting}>
        Đặt phòng
      </button>
      {feedback && (
        <p
          className={`booking-feedback booking-feedback-${feedback.type}`}
          role={feedback.type === 'error' ? 'alert' : 'status'}
          aria-live={feedback.type === 'error' ? 'assertive' : 'polite'}
        >
          {feedback.text}
        </p>
      )}
    </form>
  );
}
