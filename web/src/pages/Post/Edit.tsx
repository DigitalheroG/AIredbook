import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Form, Input, Select, Button, message, Card, Space } from 'antd';
import { createPost, updatePost, getPostById } from '../../api/post';

const { TextArea } = Input;

export default function PostEdit() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const isEdit = !!id;

  useEffect(() => {
    if (id) {
      getPostById(parseInt(id)).then((res) => {
        if (res.data.code === 200) {
          const post = res.data.data.post;
          form.setFieldsValue({
            title: post.title,
            content: post.content,
            contentType: post.contentType,
            coverUrl: post.coverUrl,
          });
        }
      });
    }
  }, [id]);

  const onFinish = async (values: {
    title: string;
    content: string;
    contentType: string;
    coverUrl?: string;
  }) => {
    setLoading(true);
    try {
      const res = isEdit
        ? await updatePost(parseInt(id!), values)
        : await createPost(values);

      if (res.data.code === 200) {
        message.success(isEdit ? '更新成功' : '创建成功');
        navigate('/post');
      } else {
        message.error(res.data.message);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      <h2 style={{ marginBottom: 24 }}>{isEdit ? '编辑草稿' : '新建草稿'}</h2>
      <Card style={{ maxWidth: 800 }}>
        <Form
          form={form}
          layout="vertical"
          onFinish={onFinish}
          initialValues={{ contentType: 'text' }}
        >
          <Form.Item
            label="标题"
            name="title"
            rules={[{ required: true, message: '请输入标题' }]}
          >
            <Input placeholder="请输入内容标题" />
          </Form.Item>

          <Form.Item label="内容类型" name="contentType">
            <Select
              options={[
                { label: '图文', value: 'text' },
                { label: '图片', value: 'image' },
                { label: '视频', value: 'video' },
              ]}
            />
          </Form.Item>

          <Form.Item label="内容正文" name="content">
            <TextArea rows={8} placeholder="请输入内容正文（支持HTML格式）" />
          </Form.Item>

          <Form.Item label="封面图URL" name="coverUrl">
            <Input placeholder="https://example.com/cover.jpg" />
          </Form.Item>

          <Form.Item>
            <Space>
              <Button type="primary" htmlType="submit" loading={loading}>
                {isEdit ? '保存修改' : '保存草稿'}
              </Button>
              <Button onClick={() => navigate('/post')}>返回列表</Button>
            </Space>
          </Form.Item>
        </Form>
      </Card>
    </div>
  );
}
